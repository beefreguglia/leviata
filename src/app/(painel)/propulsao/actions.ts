"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertPermission } from "@/lib/session";
import { audit } from "@/lib/audit";
import { runAction } from "@/lib/actions";
import { getMapConfig } from "@/lib/map-config";
import { assertInsideMap } from "@/lib/schemas/ops";
import { PROPULSION_MAPS, parsePropulsionPinForm, type PropulsionMapKey } from "@/lib/schemas/propulsao";
import { existingUploadIds } from "@/lib/uploads";

const LABEL: Record<PropulsionMapKey, string> = { MODULACAO: "mapa de modulação", TATICO: "mapa tático" };

function perm<Op extends "criar" | "editar" | "apagar">(map: PropulsionMapKey, op: Op) {
  return `${PROPULSION_MAPS[map].perm}.${op}` as const;
}

function assertMap(map: string): asserts map is PropulsionMapKey {
  if (!(map in PROPULSION_MAPS)) throw new Error("Mapa inválido");
}

async function parse(map: PropulsionMapKey, fd: FormData) {
  const config = await getMapConfig();
  if (!config) throw new Error("O mapa da cidade ainda não foi configurado (em Operações → Mapa)");
  const data = parsePropulsionPinForm(map, fd);
  assertInsideMap(data.x, data.y, config);
  return { ...data, imageIds: await existingUploadIds(data.imageIds) };
}

/** Marcador de um mapa que existe e é daquele mapa (não deixa editar o de outro mapa com a permissão errada). */
async function findPin(map: PropulsionMapKey, id: string) {
  const pin = await db.propulsionPin.findUnique({ where: { id } });
  if (!pin || pin.map !== map) throw new Error("Marcação não encontrada");
  return pin;
}

export async function createPropulsionPin(map: PropulsionMapKey, fd: FormData) {
  return runAction(async () => {
    assertMap(map);
    const viewer = await assertPermission(perm(map, "criar"));
    const pin = await db.propulsionPin.create({ data: { ...(await parse(map, fd)), map, authorId: viewer.member?.id } });
    await audit({ userId: viewer.user.id, action: "propulsion.pin.create", entity: "PropulsionPin", entityId: pin.id, summary: `Marcou "${pin.title}" no ${LABEL[map]}` });
    revalidatePath(PROPULSION_MAPS[map].path);
    return `"${pin.title}" marcado no ${LABEL[map]}`;
  });
}

export async function updatePropulsionPin(map: PropulsionMapKey, id: string, fd: FormData) {
  return runAction(async () => {
    assertMap(map);
    const viewer = await assertPermission(perm(map, "editar"));
    await findPin(map, id);
    const pin = await db.propulsionPin.update({ where: { id }, data: await parse(map, fd) });
    await audit({ userId: viewer.user.id, action: "propulsion.pin.update", entity: "PropulsionPin", entityId: id, summary: `Editou "${pin.title}" no ${LABEL[map]}` });
    revalidatePath(PROPULSION_MAPS[map].path);
    return "Marcação atualizada";
  });
}

export async function deletePropulsionPin(map: PropulsionMapKey, id: string) {
  return runAction(async () => {
    assertMap(map);
    const viewer = await assertPermission(perm(map, "apagar"));
    await findPin(map, id);
    const pin = await db.propulsionPin.delete({ where: { id } });
    await audit({ userId: viewer.user.id, action: "propulsion.pin.delete", entity: "PropulsionPin", entityId: id, summary: `Removeu "${pin.title}" do ${LABEL[map]}` });
    revalidatePath(PROPULSION_MAPS[map].path);
    return "Marcação removida";
  });
}
