import { describe, expect, it } from "vitest";
import { saveMapConfig } from "@/app/(painel)/mapa/actions";
import { createPropulsionPin, deletePropulsionPin, updatePropulsionPin } from "@/app/(painel)/propulsao/actions";
import { addPilotFeedback, createPilotProfile, deletePilotFeedback, deletePilotProfile, updatePilotProfile } from "@/app/(painel)/propulsao/pilotos/actions";
import { actAs, db, form, makeUpload, memberByName, setRankPerms } from "../helpers/db";

async function setupMap() {
  await actAs("dev-lider");
  const imageId = await makeUpload();
  expect((await saveMapConfig(form({ imageId, width: "2000", height: "1500" }))).ok).toBe(true);
}

describe("mapas da Propulsão", () => {
  it("região da modulação exige a call; fica só no mapa de modulação", async () => {
    await setupMap();
    const foto = await makeUpload();
    expect((await createPropulsionPin("MODULACAO", form({ title: "Praça", x: "10", y: "10" }))).ok).toBe(false);
    expect(await createPropulsionPin("MODULACAO", form({ title: "Praça do cubo", callName: "Cubo", x: "100", y: "200", imageIds: [foto] }))).toEqual({
      ok: true,
      message: "\"Praça do cubo\" marcado no mapa de modulação",
    });
    const pin = await db.propulsionPin.findFirstOrThrow();
    expect(pin).toMatchObject({ map: "MODULACAO", kind: "REGIAO", callName: "Cubo", imageIds: [foto] });
    expect(await db.auditLog.count({ where: { action: "propulsion.pin.create" } })).toBe(1);

    // pelo mapa tático não dá para mexer numa região da modulação
    expect((await updatePropulsionPin("TATICO", pin.id, form({ title: "X", kind: "BECO", x: "1", y: "1" }))).ok).toBe(false);
    expect((await deletePropulsionPin("TATICO", pin.id)).ok).toBe(false);
    expect((await updatePropulsionPin("MODULACAO", pin.id, form({ title: "Praça do cubo", callName: "Cubão", x: "100", y: "200" }))).ok).toBe(true);
    expect((await db.propulsionPin.findUniqueOrThrow({ where: { id: pin.id } })).callName).toBe("Cubão");
  });

  it("mapa tático: tipo, observações e ponto dentro do mapa", async () => {
    await setupMap();
    expect((await createPropulsionPin("TATICO", form({ title: "Beco do mercado", kind: "BECO", notes: "Entrar pela direita", x: "5000", y: "10" }))).ok).toBe(false);
    expect((await createPropulsionPin("TATICO", form({ title: "Beco do mercado", kind: "INVALIDO", x: "10", y: "10" }))).ok).toBe(false);
    expect((await createPropulsionPin("TATICO", form({ title: "Beco do mercado", kind: "BECO", notes: "Entrar pela direita", x: "10", y: "10" }))).ok).toBe(true);
    expect(await db.propulsionPin.findFirstOrThrow()).toMatchObject({ map: "TATICO", kind: "BECO", callName: null, notes: "Entrar pela direita" });
  });

  it("cada mapa tem a sua permissão", async () => {
    await setupMap();
    await setRankPerms("Gerente", ["painel.ver", "modulacao.ver", "tatico.criar"]);
    await actAs("dev-gerente");
    expect((await createPropulsionPin("MODULACAO", form({ title: "Porto", callName: "Porto", x: "1", y: "1" }))).ok).toBe(false);
    expect((await createPropulsionPin("TATICO", form({ title: "Pista do aeroporto", kind: "PISTA", x: "1", y: "1" }))).ok).toBe(true);
    const pin = await db.propulsionPin.findFirstOrThrow();
    expect((await deletePropulsionPin("TATICO", pin.id)).ok).toBe(false);
  });

  it("sem a imagem do mapa da cidade não marca nada", async () => {
    await actAs("dev-lider");
    expect(await createPropulsionPin("TATICO", form({ title: "Beco", kind: "BECO", x: "1", y: "1" }))).toEqual({
      ok: false,
      error: "O mapa da cidade ainda não foi configurado (em Operações → Mapa)",
    });
  });
});

describe("desenvolvimento dos pilotos", () => {
  it("cria a ficha, edita, registra e apaga feedback", async () => {
    await actAs("dev-lider");
    const nina = await memberByName("Nina Torres");
    expect(await createPilotProfile(form({ memberId: nina.id, role: "P2", strengths: "Calma na rádio", difficulties: "Reta", focus: "Calls do centro" }))).toEqual({
      ok: true,
      message: "Ficha de Nina Torres criada",
    });
    expect((await createPilotProfile(form({ memberId: nina.id }))).ok).toBe(false); // uma ficha por membro
    const p = await db.pilotProfile.findFirstOrThrow();
    expect(p).toMatchObject({ role: "P2", strengths: "Calma na rádio", difficulties: "Reta", focus: "Calls do centro" });

    expect((await updatePilotProfile(p.id, form({ role: "P1", strengths: "", difficulties: "Curva", focus: "" }))).ok).toBe(true);
    expect(await db.pilotProfile.findFirstOrThrow()).toMatchObject({ role: "P1", strengths: null, difficulties: "Curva", focus: null });

    expect((await addPilotFeedback(p.id, form({ text: "" }))).ok).toBe(false);
    expect(await addPilotFeedback(p.id, form({ text: "Boa fuga pelo porto" }))).toEqual({ ok: true, message: "Feedback registrado" });
    const fb = await db.pilotFeedback.findFirstOrThrow({ include: { author: true } });
    expect(fb.author?.rpName).toBe("Dante Moretti");
    expect((await deletePilotFeedback(fb.id)).ok).toBe(true);
    expect(await db.pilotFeedback.count()).toBe(0);
  });

  it("apagar a ficha leva os feedbacks junto, mas não o membro", async () => {
    await actAs("dev-lider");
    const nina = await memberByName("Nina Torres");
    await createPilotProfile(form({ memberId: nina.id }));
    const p = await db.pilotProfile.findFirstOrThrow();
    await addPilotFeedback(p.id, form({ text: "Primeiro treino" }));
    await deletePilotProfile(p.id).catch(() => {}); // redireciona depois de apagar
    expect(await db.pilotProfile.count()).toBe(0);
    expect(await db.pilotFeedback.count()).toBe(0);
    expect(await db.member.findUnique({ where: { id: nina.id } })).not.toBeNull();
  });

  it("sem pilotos.* não cria ficha nem feedback", async () => {
    await actAs("dev-lider");
    const nina = await memberByName("Nina Torres");
    await createPilotProfile(form({ memberId: nina.id }));
    const p = await db.pilotProfile.findFirstOrThrow();
    await actAs("dev-soldado");
    expect((await createPilotProfile(form({ memberId: (await memberByName("Léo Vieira")).id }))).ok).toBe(false);
    expect((await addPilotFeedback(p.id, form({ text: "Oi" }))).ok).toBe(false);
    expect((await updatePilotProfile(p.id, form({ role: "P1" }))).ok).toBe(false);
  });
});
