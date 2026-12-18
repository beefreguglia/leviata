import { describe, expect, it } from "vitest";
import { edgeGroupOf, findMentions, kindOf, leadershipOf, sellsFrom, LEVIATA_NODE_ID, mergeEdges, neighborsOf, normalizeText, plainExcerpt, type BoardEdge, type BoardNode } from "@/lib/board";
import { boundsOf, CARD_W, cardHeight, layoutBoard, ringOrder } from "@/lib/board-layout";

const node = (id: string, kind: BoardNode["kind"], title = id): BoardNode => ({ id, kind, title });
const edge = (from: string, to: string, kind: BoardEdge["kind"] = "integrante", extra: Partial<BoardEdge> = {}): BoardEdge => ({ id: `${from}>${to}:${kind}`, from, to, kind, ...extra });

describe("menções no texto", () => {
  const targets = [
    { id: "faccao:ballas", terms: ["Ballas", "BL"] },
    { id: "faccao:lspd", terms: ["LSPD", null] },
    { id: "pessoa:tyrone", terms: ["Tyrone Washington", "Big T"] },
    { id: "pessoa:jose", terms: ["José Álvares", undefined] },
  ];

  it("acha nome, apelido e sigla sem acento nem maiúscula, só em palavra inteira", () => {
    expect(findMentions("Tiroteio com os BALLAS; big t fugiu de moto", targets)).toEqual(["faccao:ballas", "pessoa:tyrone"]);
    expect(findMentions("Jose alvares foi visto com a lspd", targets)).toEqual(["faccao:lspd", "pessoa:jose"]);
    expect(findMentions("Os ballastros e o Bigtime", targets)).toEqual([]);
  });

  it("ignora termos com menos de 3 letras (sigla curta daria falso positivo)", () => {
    expect(findMentions("BL na área", targets)).toEqual([]);
  });

  it("normaliza e resume markdown", () => {
    expect(normalizeText("  Família  Leone! ")).toBe("familia leone");
    expect(plainExcerpt("## Título\n**forte** e [link](http://x) ![img](y)")).toBe("Título forte e link");
    expect(plainExcerpt("a".repeat(300), 10)).toHaveLength(10);
    expect(plainExcerpt("   ")).toBeUndefined();
  });

  it("tipo do cartão pelo id", () => {
    expect(kindOf("pessoa:abc")).toBe("pessoa");
    expect(kindOf("xis:abc")).toBeNull();
  });
});

describe("ligações", () => {
  const nodes = [node(LEVIATA_NODE_ID, "leviata"), node("faccao:a", "faccao"), node("pessoa:p", "pessoa"), node("diario:d", "diario")];

  it("tira repetidas, laços e pontas soltas; a ligação de estrutura vence a menção", () => {
    const merged = mergeEdges(nodes, [
      edge("pessoa:p", "faccao:a", "integrante"),
      edge("faccao:a", "pessoa:p", "mencao"),
      edge("pessoa:p", "pessoa:p", "manual"),
      edge("diario:d", "pessoa:sumiu", "mencao"),
      edge("diario:d", "faccao:a", "envolvida"),
      edge("pessoa:p", "faccao:a", "manual", { manualId: "m1" }),
    ]);
    expect(merged.map((e) => e.kind)).toEqual(["integrante", "envolvida", "manual"]);
  });

  it("vizinhos de um cartão", () => {
    const graph = { nodes, edges: [edge("pessoa:p", "faccao:a"), edge("diario:d", "faccao:a", "envolvida")] };
    expect(neighborsOf(graph, "faccao:a").map((n) => n.node.id)).toEqual(["pessoa:p", "diario:d"]);
  });
});

describe("organização do quadro", () => {
  const nodes = [
    node(LEVIATA_NODE_ID, "leviata"),
    node("faccao:a", "faccao"),
    node("faccao:b", "faccao"),
    ...Array.from({ length: 12 }, (_, i) => node(`pessoa:a${i}`, "pessoa")),
    ...Array.from({ length: 5 }, (_, i) => node(`pessoa:b${i}`, "pessoa")),
    node("pessoa:amigo", "pessoa"),
    node("lore:solta", "lore"),
  ];
  const edges = [
    edge(LEVIATA_NODE_ID, "faccao:a", "relacao"),
    edge(LEVIATA_NODE_ID, "faccao:b", "relacao"),
    ...Array.from({ length: 12 }, (_, i) => edge(`pessoa:a${i}`, "faccao:a")),
    ...Array.from({ length: 5 }, (_, i) => edge(`pessoa:b${i}`, "faccao:b")),
    edge("pessoa:amigo", "pessoa:b0", "vinculo"),
  ];
  const graph = { nodes, edges };

  it("Leviatã no centro, todo cartão com posição e nenhum cartão em cima de outro", () => {
    const layout = layoutBoard(graph);
    expect(layout[LEVIATA_NODE_ID]).toEqual({ x: 0, y: 0 });
    expect(Object.keys(layout).sort()).toEqual(nodes.map((n) => n.id).sort());
    const ids = Object.keys(layout);
    const kinds = new Map(nodes.map((n) => [n.id, n.kind]));
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = layout[ids[i]];
        const b = layout[ids[j]];
        const overlap =
          Math.abs(a.x - b.x) < CARD_W - 1 && Math.abs(a.y - b.y) < (cardHeight(kinds.get(ids[i])!) + cardHeight(kinds.get(ids[j])!)) / 2 - 1;
        expect(overlap, `${ids[i]} x ${ids[j]}`).toBe(false);
      }
    }
  });

  it("cada um fica perto da sua facção; quem só tem vínculo fica perto da pessoa", () => {
    const layout = layoutBoard(graph);
    const dist = (a: string, b: string) => Math.hypot(layout[a].x - layout[b].x, layout[a].y - layout[b].y);
    expect(dist("pessoa:a0", "faccao:a")).toBeLessThan(dist("pessoa:a0", "faccao:b"));
    expect(dist("pessoa:amigo", "faccao:b")).toBeLessThan(dist("pessoa:amigo", "faccao:a"));
    // o que não liga em nada vai para baixo de tudo
    const others = Object.entries(layout).filter(([id]) => id !== "lore:solta");
    expect(layout["lore:solta"].y).toBeGreaterThan(Math.max(...others.map(([, p]) => p.y)) - 1);
  });

  it("posição arrumada à mão vence e não se mexe", () => {
    const layout = layoutBoard(graph, { "pessoa:a3": { x: 5000, y: -4000 }, "pessoa:fantasma": { x: 1, y: 1 } });
    expect(layout["pessoa:a3"]).toEqual({ x: 5000, y: -4000 });
    expect(layout["pessoa:fantasma"]).toBeUndefined();
    const b = boundsOf(layout, new Map(nodes.map((n) => [n.id, n.kind])));
    expect(b.maxX).toBe(5000 + CARD_W / 2);
  });

  it("quadro vazio só com a Leviatã", () => {
    expect(layoutBoard({ nodes: [node(LEVIATA_NODE_ID, "leviata")], edges: [] })).toEqual({ [LEVIATA_NODE_ID]: { x: 0, y: 0 } });
  });
});

describe("facção no centro", () => {
  it("01 e 02 pelo nome (primeiro nome basta), sem confundir com nomes parecidos", () => {
    expect(leadershipOf("Bianca Delucca", "Bianca", "Ella")).toBe("01");
    expect(leadershipOf("ELLA", "Mary", "Ella")).toBe("02");
    expect(leadershipOf("Ellaine Souza", "Mary", "Ella")).toBeNull();
    expect(leadershipOf("Fulano", null, "??")).toBeNull();
  });

  it("lê o Vende da descrição", () => {
    expect(sellsFrom("**Vende:** munição, ATI e attachs.")).toBe("munição, ATI e attachs");
    expect(sellsFrom("Texto\n\n**Vende:** M16.\n\nOutra linha")).toBe("M16");
    expect(sellsFrom("Sem nada")).toBeNull();
    expect(sellsFrom(null)).toBeNull();
  });

  it("grupos de ligação do filtro", () => {
    expect(edgeGroupOf("entre")).toBe("relacoes");
    expect(edgeGroupOf("relacao")).toBe("relacoes");
    expect(edgeGroupOf("integrante")).toBe("membros");
    expect(edgeGroupOf("envolvida")).toBe("eventos");
  });

  it("facções com relação ficam lado a lado no anel", () => {
    const ties = [edge("faccao:a", "faccao:d", "entre"), edge("faccao:d", "faccao:c", "entre")];
    expect(ringOrder(["faccao:a", "faccao:b", "faccao:c", "faccao:d"], ties)).toEqual(["faccao:a", "faccao:d", "faccao:c", "faccao:b"]);
  });
});
