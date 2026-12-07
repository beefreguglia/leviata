import { normalize } from "@/lib/search";
import { PERMISSION_AREAS, type AreaDef, type CrudOp, type Permission, CRUD_LABELS } from "@/lib/permissions";
import type { Viewer } from "@/lib/session";

/**
 * As áreas do assistente: o que cada uma faz, onde fica e os começos de palavra que a abrem sozinha
 * (sem acento). As ferramentas vão para o modelo por área, para caber na cota dos modelos grátis.
 */
export const AREA_GUIDE = {
  membros: { href: "/membros", text: "Lista da fac com patente, setor, passaporte e contato. Na ficha dá para ver o histórico, promover, mudar setor e desligar.", words: "membro ficha promov promoc rebaix patente cargo setor deslig expuls readmit cadastr saiu telefone passaporte aniversario" },
  hierarquia: { href: "/hierarquia", text: "Patentes, setores e gerências. No Editar de cada cargo fica a tabela de permissões (Ver, Criar, Editar, Apagar).", words: "hierarquia patente setor gerencia cargo permiss" },
  ranking: { href: "/ranking", text: "Destaques da semana e do mês, ranking de vendas e metas contados pelo bot do Discord.", words: "ranking destaque posicao coloca melhor vendeu vendedor discord bot" },
  ausencias: { href: "/ausencias", text: "Avisar que vai ficar fora (início, volta e motivo). A gerência aprova; ausência longa dispensa a meta de farm da semana.", words: "ausen fora viaj voltei volto afast" },
  punicoes: { href: "/punicoes", text: "Advertências e punições aplicadas, marcar como cumprida e revogar.", words: "puni advert multa suspen rebaix expuls revog" },
  agenda: { href: "/agenda", text: "Ações, corridas, reuniões e treinos marcados. Cada evento tem presença (Vou, Talvez, Não vou), escalação e relatório.", words: "agenda agend evento reuniao treino corrida acao presenca relatorio marca" },
  escalacoes: { href: "/escalacoes", text: "Quem foi escalado para cada evento e em que função.", words: "escala vaga funcao" },
  perimetros: { href: "/perimetros", text: "Perímetros das ações: nome e foto vista de cima.", words: "perimetro" },
  mapa: { href: "/mapa", text: "Mapa da cidade com os lugares marcados pela fac e as rotas de coleta.", words: "mapa lugar rota parada local" },
  modulacao: { href: "/propulsao/modulacao", text: "Mapa de modulação da Propulsão: regiões e o nome da call na rádio.", words: "modulacao regiao call radio" },
  tatico: { href: "/propulsao/mapa-tatico", text: "Mapa tático da Propulsão: pontos de fuga, becos e pistas.", words: "tatico fuga beco pista" },
  pilotos: { href: "/propulsao/pilotos", text: "Desenvolvimento dos pilotos: função, pontos fortes, dificuldades e feedbacks.", words: "pilot feedback p1 p2" },
  farm: { href: "/farm", text: "Guias de farm: onde e como pegar cada matéria-prima.", words: "farm guia coleta" },
  fabricacao: { href: "/fabricacao", text: "Itens, receitas e calculadoras de quanto material é preciso para fabricar.", words: "fabric receita insumo item craft produz" },
  bau: { href: "/bau", text: "Baú da fac. Todo membro entrega o farm por aqui (conta na meta). A gerência registra movimentações, confere entregas e vê o saldo.", words: "bau farm entreg saldo estoque estorn moviment deposit retir dinheiro" },
  metas: { href: "/metas", text: "Metas de farm da semana por item e o progresso de cada membro (a semana vira na segunda).", words: "meta devendo falta" },
  encomendas: { href: "/encomendas", text: "Pedidos de outras facções ou clientes, do aberto até o entregue.", words: "encomenda pedido client" },
  vendas: { href: "/vendas", text: "Vendas registradas, com comprador, itens e valores.", words: "venda vend compr" },
  lore: { href: "/lore", text: "Artigos da história da Leviatã e da cidade.", words: "lore historia artigo" },
  diario: { href: "/diario", text: "Diário da cidade: o que aconteceu em cada dia (ações, conflitos, polícia, negócios, eventos), com hora e facção envolvida.", words: "diario registr acontec anota" },
  faccoes: { href: "/faccoes", text: "Outras facções da cidade: relação com a Leviatã, 01 e 02, território e histórico.", words: "facc alianca aliad inimig guerra relacao territorio lider" },
  dossie: { href: "/dossie", text: "Fichas de pessoas de fora: apelidos, placas, vínculos e anotações.", words: "dossie ficha pessoa placa vinculo suspeit investig telefone apelido" },
  quadro: { href: "/quadro", text: "Quadro investigativo: facções, pessoas, pistas e lugares ligados por barbantes.", words: "quadro pista barbante cartao investig" },
  mural: { href: "/mural", text: "Avisos da liderança (alguns com enquete) e flyers.", words: "mural aviso enquete flyer vot public recado" },
  lives: { href: "/lives", text: "Quem da fac está em live agora (Twitch, Kick, YouTube). Cada membro cadastra até 3 canais.", words: "live canal twitch kick youtube stream" },
  regras: { href: "/regras", text: "Regras e estatuto da Leviatã.", words: "regra estatuto conduta proibid" },
  auditoria: { href: "/auditoria", text: "Registro de tudo que foi feito no painel e por quem.", words: "auditoria log" },
  registro: { href: "/registro", text: "Os próprios dados do membro: nome na cidade, telefone e ID.", words: "registro" },
} as const;
export type AssistantArea = keyof typeof AREA_GUIDE;
export const ASSISTANT_AREAS = Object.keys(AREA_GUIDE) as [AssistantArea, ...AssistantArea[]];

const DEFS = new Map<string, AreaDef>(PERMISSION_AREAS.flatMap((g) => g.areas as readonly AreaDef[]).map((a) => [a.key, a]));
/** Patentes, setores e gerências têm permissão própria, mas ficam na página Hierarquia. */
const INSIDE: Partial<Record<AssistantArea, string[]>> = { hierarquia: ["patentes", "setores", "gerencias"] };

/** "- lore: Lore (/lore): o que é. Pode: ver, criar." para cada área que o membro alcança. */
export function guideFor(viewer: Pick<Viewer, "can">, areas: readonly AssistantArea[]) {
  return areas
    .map((key) => {
      const can = [key, ...(INSIDE[key] ?? [])].flatMap((k) => {
        const def = DEFS.get(k);
        if (!def) return [];
        const ops = (Object.keys(def.ops) as CrudOp[]).filter((op) => viewer.can(`${k}.${op}` as Permission)).map((op) => CRUD_LABELS[op].toLowerCase());
        const extras = Object.entries(def.extras ?? {}).filter(([p]) => viewer.can(p as Permission)).map(([, d]) => d.toLowerCase());
        const list = [...ops, ...extras].join(", ");
        return list ? [k === key ? list : `${def.label.toLowerCase()}: ${list}`] : [];
      });
      const g = AREA_GUIDE[key];
      return `- ${key}: ${DEFS.get(key)?.label ?? "Meu registro"} (${g.href}): ${g.text} Pode: ${can.join("; ") || "o que é do próprio membro"}.`;
    })
    .join("\n");
}

/** Áreas que a conversa já indica: a página aberta e as palavras da mensagem (as mais citadas primeiro). */
export function guessAreas(text: string, page: string | null, allowed: readonly AssistantArea[], max = 3) {
  const words = normalize(text).split(/[^a-z0-9]+/).filter(Boolean);
  return allowed
    .map((key) => {
      const g = AREA_GUIDE[key];
      const hits = g.words.split(" ").filter((stem) => words.some((w) => w.startsWith(stem))).length;
      const here = page && (page === g.href || page.startsWith(`${g.href}/`)) ? 1.5 : 0;
      return { key, score: hits + here };
    })
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((a) => a.key);
}
