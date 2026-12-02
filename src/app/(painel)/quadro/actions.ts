"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertPermission } from "@/lib/session";
import { audit } from "@/lib/audit";
import { runAction } from "@/lib/actions";
import { nodeId } from "@/lib/board";
import { boardMovesSchema, boardNodeIdSchema, boardPointSchema, parseBoardLinkForm, parseBoardNoteForm } from "@/lib/schemas/quadro";

const PATH = "/quadro";

/** Salva onde os cartões foram arrastados (vários de uma vez). */
export async function moveBoardCards(moves: { id: string; x: number; y: number }[]) {
  return runAction(async () => {
    await assertPermission("quadro.editar");
    const data = boardMovesSchema.parse(moves);
    await db.$transaction(
      data.map((m) => db.boardPosition.upsert({ where: { nodeId: m.id }, create: { nodeId: m.id, x: m.x, y: m.y }, update: { x: m.x, y: m.y } })),
    );
  });
}

/** Esquece as posições arrumadas à mão: o quadro volta a se organizar sozinho. */
export async function resetBoardLayout() {
  return runAction(async () => {
    const viewer = await assertPermission("quadro.editar");
    const { count } = await db.boardPosition.deleteMany({});
    await audit({ userId: viewer.user.id, action: "board.reset", entity: "BoardPosition", summary: `Reorganizou o quadro investigativo (${count} cartões)` });
    revalidatePath(PATH);
    return "Quadro reorganizado";
  });
}

export async function createBoardNote(at: { x: number; y: number }, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("quadro.editar");
    const { text } = parseBoardNoteForm(fd);
    const { x, y } = boardPointSchema.parse(at);
    const note = await db.$transaction(async (tx) => {
      const n = await tx.boardNote.create({ data: { text, authorId: viewer.member?.id } });
      await tx.boardPosition.create({ data: { nodeId: nodeId("pista", n.id), x, y } });
      return n;
    });
    await audit({ userId: viewer.user.id, action: "board.note.create", entity: "BoardNote", entityId: note.id, summary: "Colou uma pista no quadro investigativo" });
    revalidatePath(PATH);
    return "Pista colada no quadro";
  });
}

export async function updateBoardNote(id: string, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("quadro.editar");
    const { text } = parseBoardNoteForm(fd);
    const found = await db.boardNote.findUnique({ where: { id } });
    if (!found) throw new Error("Pista não encontrada");
    await db.boardNote.update({ where: { id }, data: { text } });
    await audit({ userId: viewer.user.id, action: "board.note.update", entity: "BoardNote", entityId: id, summary: "Editou uma pista do quadro investigativo" });
    revalidatePath(PATH);
    return "Pista atualizada";
  });
}

export async function deleteBoardNote(id: string) {
  return runAction(async () => {
    const viewer = await assertPermission("quadro.editar");
    const key = nodeId("pista", id);
    const found = await db.boardNote.findUnique({ where: { id } });
    if (!found) throw new Error("Pista não encontrada");
    await db.$transaction([
      db.boardLink.deleteMany({ where: { OR: [{ fromId: key }, { toId: key }] } }),
      db.boardPosition.deleteMany({ where: { nodeId: key } }),
      db.boardNote.delete({ where: { id } }),
    ]);
    await audit({ userId: viewer.user.id, action: "board.note.delete", entity: "BoardNote", entityId: id, summary: "Tirou uma pista do quadro investigativo" });
    revalidatePath(PATH);
    return "Pista removida";
  });
}

/** Barbante entre dois cartões (com legenda opcional). Ligar de novo o mesmo par só troca a legenda. */
export async function createBoardLink(fromId: string, fd: FormData) {
  return runAction(async () => {
    const viewer = await assertPermission("quadro.editar");
    const from = boardNodeIdSchema.parse(fromId);
    const { toId, label } = parseBoardLinkForm(fd);
    if (toId === from) throw new Error("Escolha outro cartão: o barbante liga dois cartões diferentes");
    const existing = await db.boardLink.findFirst({ where: { OR: [{ fromId: from, toId }, { fromId: toId, toId: from }] } });
    const link = existing
      ? await db.boardLink.update({ where: { id: existing.id }, data: { label } })
      : await db.boardLink.create({ data: { fromId: from, toId, label, authorId: viewer.member?.id } });
    await audit({ userId: viewer.user.id, action: "board.link.create", entity: "BoardLink", entityId: link.id, summary: `Ligou ${from} a ${toId} no quadro investigativo` });
    revalidatePath(PATH);
    return existing ? "Barbante atualizado" : "Barbante ligado";
  });
}

export async function deleteBoardLink(id: string) {
  return runAction(async () => {
    const viewer = await assertPermission("quadro.editar");
    const found = await db.boardLink.findUnique({ where: { id } });
    if (!found) throw new Error("Barbante não encontrado");
    await db.boardLink.delete({ where: { id } });
    await audit({ userId: viewer.user.id, action: "board.link.delete", entity: "BoardLink", entityId: id, summary: "Cortou um barbante do quadro investigativo" });
    revalidatePath(PATH);
    return "Barbante cortado";
  });
}
