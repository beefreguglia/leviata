"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import * as agenda from "@/app/(painel)/agenda/actions";
import * as ausencias from "@/app/(painel)/ausencias/actions";
import * as bau from "@/app/(painel)/bau/actions";
import * as diario from "@/app/(painel)/diario/actions";
import * as dossie from "@/app/(painel)/dossie/actions";
import * as encomendas from "@/app/(painel)/encomendas/actions";
import * as fabricacao from "@/app/(painel)/fabricacao/actions";
import * as faccoes from "@/app/(painel)/faccoes/actions";
import * as farm from "@/app/(painel)/farm/actions";
import * as hierarquia from "@/app/(painel)/hierarquia/actions";
import * as lives from "@/app/(painel)/lives/actions";
import * as lore from "@/app/(painel)/lore/actions";
import * as mapa from "@/app/(painel)/mapa/actions";
import * as membros from "@/app/(painel)/membros/actions";
import * as metas from "@/app/(painel)/metas/actions";
import * as mural from "@/app/(painel)/mural/actions";
import * as perimetros from "@/app/(painel)/perimetros/actions";
import * as propulsao from "@/app/(painel)/propulsao/actions";
import * as pilotos from "@/app/(painel)/propulsao/pilotos/actions";
import * as punicoes from "@/app/(painel)/punicoes/actions";
import * as quadro from "@/app/(painel)/quadro/actions";
import * as registro from "@/app/(painel)/registro/actions";
import * as regras from "@/app/(painel)/regras/actions";
import * as vendas from "@/app/(painel)/vendas/actions";
import type { ActionResult } from "@/lib/actions";
import { FLASH, type FlashCode } from "@/lib/flash-codes";
import { toFormData, type AssistantActionKey, type FormFields } from "./action-keys";

/**
 * O membro clicou em Confirmar num cartão do assistente. Chama a MESMA ação do formulário da tela,
 * então a permissão, a validação e a auditoria são as de sempre.
 */
type Run = (id: string, fd: FormData) => Promise<ActionResult>;
const create = (fn: (fd: FormData) => Promise<ActionResult>): Run => (_id, fd) => fn(fd);
const byId = (fn: (id: string) => Promise<ActionResult>): Run => (id) => fn(id);
const point = (fd: FormData) => ({ x: Number(fd.get("x")), y: Number(fd.get("y")) });
const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

const RUN: Record<AssistantActionKey, Run> = {
  "membros.cadastrar": create(membros.createMember),
  "membros.editar": membros.updateMember,
  "membros.patente": membros.changeRank,
  "membros.setor": membros.setMemberSector,
  "membros.desligar": membros.dismissMember,
  "membros.readmitir": byId(membros.readmitMember),
  "patentes.criar": create(hierarquia.createRank),
  "patentes.editar": hierarquia.updateRank,
  "patentes.apagar": byId(hierarquia.deleteRank),
  "setores.criar": create(hierarquia.createSector),
  "setores.editar": hierarquia.updateSector,
  "setores.apagar": byId(hierarquia.deleteSector),
  "gerencias.criar": create(hierarquia.createManagement),
  "gerencias.editar": hierarquia.updateManagement,
  "gerencias.apagar": byId(hierarquia.deleteManagement),
  "ausencia.avisar": create(ausencias.createAbsence),
  "ausencia.aprovar": (id) => ausencias.reviewAbsence(id, true),
  "ausencia.recusar": (id) => ausencias.reviewAbsence(id, false),
  "ausencia.cancelar": byId(ausencias.cancelAbsence),
  "punicoes.aplicar": create(punicoes.createPunishment),
  "punicoes.cumprir": byId(punicoes.completePunishment),
  "punicoes.revogar": punicoes.revokePunishment,
  "registro.salvar": create(registro.saveMyRegistration),

  "agenda.criar": create(agenda.createEvent),
  "agenda.editar": agenda.updateEvent,
  "agenda.status": (id, fd) => agenda.setEventStatus(id, text(fd, "status") as Parameters<typeof agenda.setEventStatus>[1]),
  "agenda.apagar": byId(agenda.deleteEvent),
  "agenda.presenca": (id, fd) => agenda.setAttendance(id, text(fd, "status") as Parameters<typeof agenda.setAttendance>[1]),
  "agenda.relatorio": agenda.saveReport,
  "escalacao.salvar": agenda.saveLineup,
  "escalacao.publicar": byId(agenda.publishLineup),
  "perimetros.criar": create(perimetros.createPerimeter),
  "perimetros.editar": perimetros.updatePerimeter,
  "perimetros.apagar": byId(perimetros.deletePerimeter),
  "mapa.imagem": create(mapa.saveMapConfig),
  "mapa.criar": create(mapa.createPin),
  "mapa.editar": mapa.updatePin,
  "mapa.apagar": byId(mapa.deletePin),
  "mapa.rota": async (key, fd) => {
    const r = await mapa.saveRouteProgress(key, fd.getAll("done").map(Number));
    return r.ok ? { ok: true, message: "Progresso da rota salvo" } : r;
  },

  "modulacao.criar": (_id, fd) => propulsao.createPropulsionPin("MODULACAO", fd),
  "modulacao.editar": (id, fd) => propulsao.updatePropulsionPin("MODULACAO", id, fd),
  "modulacao.apagar": (id) => propulsao.deletePropulsionPin("MODULACAO", id),
  "tatico.criar": (_id, fd) => propulsao.createPropulsionPin("TATICO", fd),
  "tatico.editar": (id, fd) => propulsao.updatePropulsionPin("TATICO", id, fd),
  "tatico.apagar": (id) => propulsao.deletePropulsionPin("TATICO", id),
  "pilotos.criar": create(pilotos.createPilotProfile),
  "pilotos.editar": pilotos.updatePilotProfile,
  "pilotos.apagar": byId(pilotos.deletePilotProfile),
  "pilotos.feedback": pilotos.addPilotFeedback,
  "pilotos.feedback.apagar": byId(pilotos.deletePilotFeedback),

  "farm.criar": create(farm.createFarmGuide),
  "farm.editar": farm.updateFarmGuide,
  "farm.apagar": byId(farm.deleteFarmGuide),
  "farm.entregar": create(bau.deliverFarm),
  "itens.criar": create(fabricacao.createItem),
  "itens.editar": fabricacao.updateItem,
  "itens.apagar": byId(fabricacao.deleteItem),
  "receitas.criar": create(fabricacao.createRecipe),
  "receitas.editar": fabricacao.updateRecipe,
  "receitas.apagar": byId(fabricacao.deleteRecipe),
  "bau.movimentar": create(bau.registerMove),
  "bau.conferir": byId(bau.confirmMove),
  "bau.estornar": byId(bau.reverseMove),
  "bau.cancelar": byId(bau.cancelMyDelivery),
  "metas.criar": create(metas.createGoal),
  "metas.editar": metas.updateGoalQuantity,
  "metas.apagar": byId(metas.deleteGoal),
  "encomendas.criar": create(encomendas.createOrder),
  "encomendas.editar": encomendas.updateOrder,
  "encomendas.mover": (id, fd) => encomendas.moveOrder(id, text(fd, "status")),
  "encomendas.entregar": encomendas.deliverOrder,
  "encomendas.apagar": byId(encomendas.deleteOrder),
  "vendas.criar": create(vendas.createSale),
  "vendas.cancelar": vendas.cancelSale,

  "lore.criar": create(lore.createLore),
  "lore.editar": lore.updateLore,
  "lore.apagar": byId(lore.deleteLore),
  "faccoes.criar": create(faccoes.createFaction),
  "faccoes.editar": faccoes.updateFaction,
  "faccoes.apagar": byId(faccoes.deleteFaction),
  "faccoes.historico": faccoes.addFactionEvent,
  "faccoes.historico.apagar": byId(faccoes.deleteFactionEvent),
  "faccoes.relacao": faccoes.saveFactionTie,
  "faccoes.relacao.apagar": byId(faccoes.deleteFactionTie),
  "diario.registrar": create(diario.createDiaryEntry),
  "diario.editar": diario.updateDiaryEntry,
  "diario.apagar": byId(diario.deleteDiaryEntry),
  "dossie.criar": create(dossie.createDossier),
  "dossie.editar": dossie.updateDossier,
  "dossie.apagar": byId(dossie.deleteDossier),
  "dossie.placa": dossie.addVehicle,
  "dossie.placa.apagar": byId(dossie.removeVehicle),
  "dossie.vinculo": dossie.addDossierLink,
  "dossie.vinculo.apagar": byId(dossie.removeDossierLink),
  "quadro.pista": (_id, fd) => quadro.createBoardNote(point(fd), fd),
  "quadro.pista.editar": quadro.updateBoardNote,
  "quadro.pista.apagar": byId(quadro.deleteBoardNote),
  "quadro.ligar": quadro.createBoardLink,
  "quadro.desligar": byId(quadro.deleteBoardLink),
  "quadro.mover": async (id, fd) => {
    const r = await quadro.moveBoardCards([{ id, ...point(fd) }]);
    return r.ok ? { ok: true, message: "Cartão movido" } : r;
  },
  "quadro.reorganizar": () => quadro.resetBoardLayout(),

  "mural.publicar": create(mural.createNotice),
  "mural.editar": mural.updateNotice,
  "mural.fixar": byId(mural.toggleNoticePin),
  "mural.apagar": byId(mural.deleteNotice),
  "mural.votar": (id, fd) => mural.votePoll(id, text(fd, "optionId")),
  "flyers.criar": create(mural.createFlyer),
  "flyers.apagar": byId(mural.deleteFlyer),
  "lives.adicionar": create(lives.addStreamChannel),
  "lives.remover": byId(lives.removeStreamChannel),
  "lives.atualizar": () => lives.refreshStreamsNow(),
  "regras.criar": create(regras.createRule),
  "regras.editar": regras.updateRule,
  "regras.apagar": byId(regras.deleteRule),
};

export type AssistantActionResult = ActionResult & { href?: string };

export async function confirmAssistantAction(action: AssistantActionKey, fields: FormFields, target?: string): Promise<AssistantActionResult> {
  if (!Object.hasOwn(RUN, action)) return { ok: false, error: "Ação desconhecida" };
  const clean = Object.entries(fields ?? {}).filter(([, v]) => typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string")));
  try {
    return await RUN[action](typeof target === "string" ? target : "", toFormData(Object.fromEntries(clean)));
  } catch (err) {
    // algumas telas redirecionam depois de salvar; no chat a pessoa fica onde está e ganha o link
    if (!isRedirectError(err)) throw err;
    const url = new URL(err.digest.split(";").slice(2, -2).join(";"), "http://painel");
    const code = url.searchParams.get("ok") as FlashCode | null;
    if (!code || !Object.hasOwn(FLASH, code)) throw err;
    return { ok: true, message: FLASH[code], href: code === "apagado" ? undefined : url.pathname };
  }
}
