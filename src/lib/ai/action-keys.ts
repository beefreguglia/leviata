/** Ações que o membro confirma no chat. Cada uma chama a mesma Server Action da tela (`actions.ts`). */
export const ASSISTANT_ACTIONS = [
  // fac
  "membros.cadastrar", "membros.editar", "membros.patente", "membros.setor", "membros.desligar", "membros.readmitir",
  "patentes.criar", "patentes.editar", "patentes.apagar",
  "setores.criar", "setores.editar", "setores.apagar",
  "gerencias.criar", "gerencias.editar", "gerencias.apagar",
  "ausencia.avisar", "ausencia.aprovar", "ausencia.recusar", "ausencia.cancelar",
  "punicoes.aplicar", "punicoes.cumprir", "punicoes.revogar",
  "registro.salvar",
  // operações
  "agenda.criar", "agenda.editar", "agenda.status", "agenda.apagar", "agenda.presenca", "agenda.relatorio",
  "escalacao.salvar", "escalacao.publicar",
  "perimetros.criar", "perimetros.editar", "perimetros.apagar",
  "mapa.imagem", "mapa.criar", "mapa.editar", "mapa.apagar", "mapa.rota",
  // propulsão
  "modulacao.criar", "modulacao.editar", "modulacao.apagar",
  "tatico.criar", "tatico.editar", "tatico.apagar",
  "pilotos.criar", "pilotos.editar", "pilotos.apagar", "pilotos.feedback", "pilotos.feedback.apagar",
  // economia
  "farm.criar", "farm.editar", "farm.apagar", "farm.entregar",
  "itens.criar", "itens.editar", "itens.apagar",
  "receitas.criar", "receitas.editar", "receitas.apagar",
  "bau.movimentar", "bau.conferir", "bau.estornar", "bau.cancelar",
  "metas.criar", "metas.editar", "metas.apagar",
  "encomendas.criar", "encomendas.editar", "encomendas.mover", "encomendas.entregar", "encomendas.apagar",
  "vendas.criar", "vendas.cancelar",
  // cidade
  "lore.criar", "lore.editar", "lore.apagar",
  "faccoes.criar", "faccoes.editar", "faccoes.apagar", "faccoes.historico", "faccoes.historico.apagar", "faccoes.relacao", "faccoes.relacao.apagar",
  "diario.registrar", "diario.editar", "diario.apagar",
  "dossie.criar", "dossie.editar", "dossie.apagar", "dossie.placa", "dossie.placa.apagar", "dossie.vinculo", "dossie.vinculo.apagar",
  "quadro.pista", "quadro.pista.editar", "quadro.pista.apagar", "quadro.ligar", "quadro.desligar", "quadro.mover", "quadro.reorganizar",
  // comunicação
  "mural.publicar", "mural.editar", "mural.fixar", "mural.apagar", "mural.votar",
  "flyers.criar", "flyers.apagar",
  "lives.adicionar", "lives.remover", "lives.atualizar",
  // gestão
  "regras.criar", "regras.editar", "regras.apagar",
] as const;
export type AssistantActionKey = (typeof ASSISTANT_ACTIONS)[number];

/** Valor de um campo do formulário (lista = campo repetido, como nas imagens). */
export type FormValue = string | string[];
export type FormFields = Record<string, FormValue>;

/** Cartão de confirmação que aparece no chat. Nada é salvo antes do membro confirmar. */
export type PendingAction = {
  id: string;
  action: AssistantActionKey;
  title: string;
  lines: string[];
  /** campos do formulário, exatamente como a tela mandaria */
  fields: FormFields;
  /** id do registro que a ação muda (editar, apagar…) */
  target?: string;
  /** apaga ou tira algo: o botão fica vermelho e não entra no "Confirmar todos" */
  danger?: boolean;
  /** lugar no mapa: o membro clica na imagem para escolher o ponto (campos x e y) */
  pick?: { imageId: string; width: number; height: number };
};

export function toFormData(fields: FormFields) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) v.forEach((x) => fd.append(k, x));
    else fd.set(k, v);
  }
  return fd;
}
