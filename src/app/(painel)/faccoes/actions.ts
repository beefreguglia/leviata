"use server";

import { revalidatePath } from "next/cache";
import { redirectWithToast } from "@/lib/flash";
import { db } from "@/lib/db";
import { assertPermission } from "@/lib/session";
import { audit } from "@/lib/audit";
import { runAction } from "@/lib/actions";
import { FACTION_RELATION, FACTION_TIE } from "@/lib/labels";
import { parseFactionEventForm, parseFactionForm, parseFactionTieForm, tiePair } from "@/lib/schemas/content";
import { existingUploadIds } from "@/lib/uploads";

async function parse(fd: FormData) {
  const data = parseFactionForm(fd);
  const [logoId] = data.logoId ? await existingUploadIds([data.logoId]) : [];
  return { ...data, logoId: logoId ?? null };
}

async function ensureNameFree(name: string, exceptId?: string) {
  const other = await db.faction.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (other && other.id !== exceptId) throw new Error(`Já existe a facção ${other.name}`);
}

function revalidate(id?: string) {
  revalidatePath("/faccoes");
  if (id) revalidatePath(`/faccoes/${id}`);
}

export async function createFaction(fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("faccoes.criar");
    const data = await parse(fd);
    await ensureNameFree(data.name);
    const faction = await db.faction.create({ data });
    await audit({ userId: viewer.user.id, action: "faction.create", entity: "Faction", entityId: faction.id, summary: `Cadastrou a facção ${faction.name}` });
    revalidate();
    return `${faction.name} cadastrada`;
  });
}

export async function updateFaction(id: string, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("faccoes.editar");
    const data = await parse(fd);
    await ensureNameFree(data.name, id);
    const before = await db.faction.findUniqueOrThrow({ where: { id } });

    await db.$transaction(async (tx) => {
      await tx.faction.update({ where: { id }, data });
      if (before.relation !== data.relation) {
        await tx.factionEvent.create({
          data: {
            factionId: id,
            kind: "RELACAO",
            title: `Relação: ${FACTION_RELATION[before.relation].label} → ${FACTION_RELATION[data.relation].label}`,
            authorId: viewer.member?.id,
          },
        });
      }
    });
    await audit({
      userId: viewer.user.id,
      action: "faction.update",
      entity: "Faction",
      entityId: id,
      summary: `Editou a facção ${data.name}`,
      data: before.relation !== data.relation ? { relation: [before.relation, data.relation] } : undefined,
    });
    revalidate(id);
    return "Facção atualizada";
  });
}

export async function deleteFaction(id: string) {
  const result = await runAction(async () => {
    const viewer = await assertPermission("faccoes.apagar");
    const faction = await db.faction.delete({ where: { id } });
    await audit({ userId: viewer.user.id, action: "faction.delete", entity: "Faction", entityId: id, summary: `Apagou a facção ${faction.name}` });
    revalidate();
  });
  if (result.ok) redirectWithToast("/faccoes", "apagado");
  return result;
}

export async function addFactionEvent(factionId: string, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("faccoes.editar");
    const data = parseFactionEventForm(fd);
    const event = await db.factionEvent.create({
      data: { ...data, happenedAt: data.happenedAt ?? new Date(), factionId, authorId: viewer.member?.id },
      include: { faction: true },
    });
    await audit({ userId: viewer.user.id, action: "faction.event", entity: "Faction", entityId: factionId, summary: `${event.faction.name}: ${event.title}` });
    revalidate(factionId);
    return "Registrado no histórico";
  });
}

export async function deleteFactionEvent(id: string) {
  return runAction(async () => {
    const viewer = await assertPermission("faccoes.editar");
    const event = await db.factionEvent.delete({ where: { id }, include: { faction: true } });
    await audit({ userId: viewer.user.id, action: "faction.event.delete", entity: "Faction", entityId: event.factionId, summary: `Removeu do histórico de ${event.faction.name}: ${event.title}` });
    revalidate(event.factionId);
    return "Removido do histórico";
  });
}

/**
 * Relação desta facção com outra (aliança, negócios, tensão, guerra). Se o par já tem relação, troca o tipo
 * e a observação. Quando o tipo muda, fica registrado no histórico das duas.
 */
export async function saveFactionTie(factionId: string, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("faccoes.editar");
    const data = parseFactionTieForm(fd);
    if (data.otherId === factionId) throw new Error("Escolha outra facção: a relação é entre duas facções diferentes");
    const [self, other] = await Promise.all([db.faction.findUnique({ where: { id: factionId } }), db.faction.findUnique({ where: { id: data.otherId } })]);
    if (!self || !other) throw new Error("Facção não encontrada");
    const pair = tiePair(self.id, other.id);
    const before = await db.factionTie.findUnique({ where: { aId_bId: pair } });
    const label = FACTION_TIE[data.kind].label;

    await db.$transaction(async (tx) => {
      await tx.factionTie.upsert({
        where: { aId_bId: pair },
        create: { ...pair, kind: data.kind, notes: data.notes, authorId: viewer.member?.id },
        update: { kind: data.kind, notes: data.notes },
      });
      if (before?.kind !== data.kind) {
        const change = before ? `${FACTION_TIE[before.kind].label} → ${label}` : label;
        await tx.factionEvent.createMany({
          data: [
            { factionId: self.id, kind: "RELACAO", title: `Com ${other.name}: ${change}`, description: data.notes, authorId: viewer.member?.id },
            { factionId: other.id, kind: "RELACAO", title: `Com ${self.name}: ${change}`, description: data.notes, authorId: viewer.member?.id },
          ],
        });
      }
    });
    await audit({
      userId: viewer.user.id,
      action: "faction.tie",
      entity: "Faction",
      entityId: self.id,
      summary: `${self.name} × ${other.name}: ${label}`,
      data: { other: other.id, kind: data.kind, before: before?.kind ?? null },
    });
    revalidate(self.id);
    revalidatePath(`/faccoes/${other.id}`);
    revalidatePath("/quadro");
    return before ? `Relação com ${other.name} atualizada` : `Relação com ${other.name} registrada`;
  });
}

export async function deleteFactionTie(id: string) {
  return runAction(async () => {
    const viewer = await assertPermission("faccoes.editar");
    const tie = await db.factionTie.findUnique({ where: { id }, include: { a: true, b: true } });
    if (!tie) throw new Error("Relação não encontrada");
    await db.$transaction([
      db.factionTie.delete({ where: { id } }),
      db.factionEvent.createMany({
        data: [
          { factionId: tie.aId, kind: "RELACAO", title: `Com ${tie.b.name}: ${FACTION_TIE[tie.kind].label} encerrada`, authorId: viewer.member?.id },
          { factionId: tie.bId, kind: "RELACAO", title: `Com ${tie.a.name}: ${FACTION_TIE[tie.kind].label} encerrada`, authorId: viewer.member?.id },
        ],
      }),
    ]);
    await audit({ userId: viewer.user.id, action: "faction.tie.delete", entity: "Faction", entityId: tie.aId, summary: `${tie.a.name} × ${tie.b.name}: relação encerrada` });
    revalidate(tie.aId);
    revalidatePath(`/faccoes/${tie.bId}`);
    revalidatePath("/quadro");
    return "Relação encerrada";
  });
}
