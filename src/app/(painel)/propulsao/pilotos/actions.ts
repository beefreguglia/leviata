"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertPermission } from "@/lib/session";
import { audit } from "@/lib/audit";
import { runAction } from "@/lib/actions";
import { redirectWithToast } from "@/lib/flash";
import { isGone } from "@/lib/members";
import { parsePilotFeedbackForm, parsePilotProfileForm } from "@/lib/schemas/propulsao";

const BASE = "/propulsao/pilotos";

function revalidate(id?: string) {
  revalidatePath(BASE);
  if (id) revalidatePath(`${BASE}/${id}`);
}

export async function createPilotProfile(fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("pilotos.criar");
    const memberId = fd.get("memberId");
    if (typeof memberId !== "string" || !memberId) throw new Error("Escolha o piloto");
    const member = await db.member.findUnique({ where: { id: memberId }, include: { pilotProfile: true } });
    if (!member || isGone(member.status)) throw new Error("Membro não encontrado");
    if (member.pilotProfile) throw new Error(`${member.rpName} já tem ficha. Edite a existente.`);
    const profile = await db.pilotProfile.create({ data: { ...parsePilotProfileForm(fd), memberId } });
    await audit({ userId: viewer.user.id, action: "pilot.create", entity: "PilotProfile", entityId: profile.id, summary: `Criou a ficha de piloto de ${member.rpName}` });
    revalidate();
    return `Ficha de ${member.rpName} criada`;
  });
}

export async function updatePilotProfile(id: string, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("pilotos.editar");
    const profile = await db.pilotProfile.update({ where: { id }, data: parsePilotProfileForm(fd), include: { member: true } });
    await audit({ userId: viewer.user.id, action: "pilot.update", entity: "PilotProfile", entityId: id, summary: `Editou a ficha de piloto de ${profile.member.rpName}` });
    revalidate(id);
    return "Ficha atualizada";
  });
}

export async function deletePilotProfile(id: string) {
  const result = await runAction(async () => {
    const viewer = await assertPermission("pilotos.apagar");
    const profile = await db.pilotProfile.delete({ where: { id }, include: { member: true } });
    await audit({ userId: viewer.user.id, action: "pilot.delete", entity: "PilotProfile", entityId: id, summary: `Apagou a ficha de piloto de ${profile.member.rpName}` });
    revalidate();
  });
  if (result.ok) redirectWithToast(BASE, "apagado");
  return result;
}

export async function addPilotFeedback(profileId: string, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("pilotos.criar");
    const { text } = parsePilotFeedbackForm(fd);
    const profile = await db.pilotProfile.findUnique({ where: { id: profileId }, include: { member: true } });
    if (!profile) throw new Error("Ficha não encontrada");
    const fb = await db.pilotFeedback.create({ data: { text, profileId, authorId: viewer.member?.id ?? null } });
    await audit({ userId: viewer.user.id, action: "pilot.feedback", entity: "PilotFeedback", entityId: fb.id, summary: `Registrou feedback para ${profile.member.rpName}` });
    revalidate(profileId);
    return "Feedback registrado";
  });
}

export async function deletePilotFeedback(id: string) {
  return runAction(async () => {
    const viewer = await assertPermission("pilotos.apagar");
    const fb = await db.pilotFeedback.delete({ where: { id }, include: { profile: { include: { member: true } } } });
    await audit({ userId: viewer.user.id, action: "pilot.feedback.delete", entity: "PilotFeedback", entityId: id, summary: `Apagou um feedback de ${fb.profile.member.rpName}` });
    revalidate(fb.profileId);
    return "Feedback apagado";
  });
}
