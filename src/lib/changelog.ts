/**
 * Novidades do painel — escritas para os membros (não para programadores).
 * Para anunciar uma mudança: adicione uma entrada NO TOPO com um `id` novo e faça o deploy.
 * No deploy de produção o painel posta a entrada mais nova no canal do Discord
 * (DISCORD_WEBHOOK_NOVIDADES) — cada `id` é anunciado uma vez só. Não há página no painel.
 */
export type ChangelogEntry = {
  /** identificador único e estável (ex.: "2026-11-07-vendas") */
  id: string;
  /** data no formato AAAA-MM-DD */
  date: string;
  title: string;
  items: string[];
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: "2026-12-18-quadro-cortica",
    date: "2026-12-18",
    title: "Quadro investigativo com cara de mural de investigação",
    items: [
      "O **Quadro investigativo** virou um mural de cortiça, com cartões presos por alfinetes e ligados por barbante.",
      "Cada coisa tem o seu papel: a facção é uma pasta com a relação carimbada, a pessoa é uma polaroide, o diário e o histórico são relatórios datilografados, a lore é uma ficha pautada e a pista é um post-it.",
      "Os nomes das ligações aparecem em etiquetas de papel presas no barbante.",
    ],
  },
  {
    id: "2026-12-18-relacoes-entre-faccoes",
    date: "2026-12-18",
    title: "Relações entre facções e facção no centro do quadro",
    items: [
      "Na página de cada facção há uma seção nova, **Relações com outras facções**, para registrar quem é aliado, quem faz negócios, quem está em tensão e quem está em guerra, com uma observação. Cada mudança entra no histórico das duas facções.",
      "No **Quadro investigativo** cada facção virou o centro do seu grupo. O cartão mostra o 01, o 02, o que ela vende e quantos membros e eventos tem, e as fichas do 01 e do 02 aparecem marcadas.",
      "As relações aparecem no quadro como linhas grossas e coloridas, sempre com o nome escrito. Facções que têm relação ficam lado a lado.",
      "No quadro, o botão **Mapa político** mostra só as facções e as relações entre elas. Os novos filtros de **Ligações** escondem ou mostram relações, membros, eventos, menções e barbantes, e o painel do cartão separa as ligações por tipo.",
    ],
  },
  {
    id: "2026-12-07-ranking-discord",
    date: "2026-12-07",
    title: "Ranking e destaques do Discord no painel",
    items: [
      "Página nova **Ranking** (em Fac): destaque da semana e do mês, ranking de vendas e metas, com os dados do bot do Discord.",
      "O **Início** mostra os destaques e os 5 primeiros em vendas, e a sua posição aparece marcada.",
      "A **Agenda** lista também os eventos marcados no Discord.",
      "Nas telas com cards lado a lado, cada card agora ocupa só o espaço do próprio conteúdo.",
    ],
  },
  {
    id: "2026-12-07-assistente-completo",
    date: "2026-12-07",
    title: "O Assistente agora faz tudo que você faz no painel",
    items: [
      "Peça no chat e o **Assistente** consulta, cria, edita ou apaga em todas as áreas que o seu cargo libera: membros, agenda, baú, encomendas, vendas, dossiê, quadro, mural e as outras.",
      "Antes de salvar ele mostra um cartão com o que vai mudar (**antes → depois**). Nada muda até você clicar em **Confirmar**. Com vários pedidos de uma vez, use **Confirmar todos**.",
      "Dá para **anexar ou colar imagens** na conversa (prints do dossiê, flyers, perímetros) e marcar lugares clicando no mapa dentro do próprio chat.",
    ],
  },
  {
    id: "2026-12-02-quadro-investigativo",
    date: "2026-12-02",
    title: "Quadro investigativo, Dossiê em cartões e receitas revisadas",
    items: [
      "Página nova **Quadro investigativo** (em Cidade): facções, pessoas do dossiê, diário, lore, histórico das facções e lugares do mapa num quadro só, ligados por barbantes. As ligações aparecem sozinhas, inclusive quando um texto cita o nome de uma facção ou pessoa.",
      "Clique num cartão para ver as ligações dele e abrir a página de origem. A Investigativa pode arrastar os cartões, **colar pistas** e **puxar barbantes** com legenda.",
      "O **Dossiê** agora mostra um cartão por pessoa (foto, facção, telefone, ID e placas), com a borda na cor da facção e as fichas agrupadas por facção.",
      "Fabricação: nova receita de **Munição de Rifle**; Munição de Pistola, Ati FX45 e Pente Estendido atualizadas com a planilha nova da gerência.",
    ],
  },
  {
    id: "2026-11-30-propulsao",
    date: "2026-11-30",
    title: "Propulsão: mapas do setor e desenvolvimento dos pilotos",
    items: [
      "Nova categoria **Propulsão** no menu, para o setor de corrida.",
      "**Mapa de modulação**: cada região tem a foto do local e o nome da call que usamos na rádio. O modo treino esconde as calls para os P2 praticarem.",
      "**Mapa tático**: pontos de fuga, becos e pistas de corrida com observações.",
      "**Desenvolvimento**: ficha de cada piloto com a função (P1/P2), os pontos fortes, as dificuldades, o foco dos treinos e os feedbacks.",
    ],
  },
  {
    id: "2026-11-30-receitas-armas",
    date: "2026-11-30",
    title: "Receitas de armas e acessórios na Fabricação",
    items: [
      "A Fabricação já vem com as receitas de AMT 380, HK P7M10, Ati FX45, Munição de Pistola e de Sub, Empunhadura, Lanterna Tática, Mira Holográfica, Pente Estendido e Silenciador.",
      "Escolha qualquer uma nas calculadoras para ver o total de materiais e de Real Sujo. Peso, economia e raridade aparecem na receita.",
    ],
  },
  {
    id: "2026-11-26-busca-autocomplete",
    date: "2026-11-26",
    title: "Selects e buscas com autocomplete",
    items: [
      "Todas as listas de escolha agora aceitam digitar: escreva **parte do nome** e as opções se filtram (sem precisar de acento ou maiúscula)",
      "As buscas de **Membros**, **Lore**, **Dossiê** e do **Mapa** mostram sugestões enquanto você digita; clique numa para abrir direto",
      "Dá para buscar com as palavras em qualquer ordem (\"torres nina\" acha Nina Torres) e até abreviado (\"blls\" acha Ballas)",
    ],
  },
  {
    id: "2026-11-24-mapa-rotas",
    date: "2026-11-24",
    title: "Rotas de coleta no mapa",
    items: [
      "No **Mapa**, em **Rotas**, escolha **Containers Sul** (30 paradas) ou **Caixas CPT** (108 paradas): a rota aparece desenhada com as paradas numeradas",
      "O painel mostra a próxima parada; marque cada uma como feita (ou toque no número), volte uma ou recomece. Seu progresso fica salvo",
      "Os pontos do mapa ficaram menores, para marcar os lugares com mais precisão",
    ],
  },
  {
    id: "2026-11-24-assistente",
    date: "2026-11-24",
    title: "Assistente de IA no painel",
    items: [
      "Botão **Assistente** no canto da tela: pergunte como usar o painel ou peça para ele fazer algo",
      "Ele consulta a agenda, suas metas, o diário, o mural, as facções e os membros, sempre dentro do que o seu cargo pode ver",
      "Também prepara registros no diário, avisos de ausência, entregas de farm, avisos e eventos, e **nada é salvo antes de você clicar em Confirmar**",
    ],
  },
  {
    id: "2026-11-19-diario",
    date: "2026-11-19",
    title: "Diário da cidade",
    items: [
      "Página nova **Diário** (em Cidade): registre o que aconteceu no dia — ações, conflitos, polícia, negócios e eventos",
      "Cada registro tem a hora, o tipo e, se quiser, a facção envolvida e os detalhes",
      "Use as setas ou a faixa da semana para ver os outros dias; um pontinho mostra os dias com registro",
    ],
  },
  {
    id: "2026-11-19-faccoes-contraste",
    date: "2026-11-19",
    title: "Siglas das facções mais legíveis",
    items: ["A sigla no ícone da facção fica **branca em cores escuras** e **escura em cores claras**, para dar sempre para ler"],
  },
  {
    id: "2026-11-19-faccoes-01-02",
    date: "2026-11-19",
    title: "Facções: 01, 02 e duas cores",
    items: [
      "Cada facção agora tem o **01 (Líder)** e o **02 (Vice-líder)**, mostrados no topo da página dela",
      "Facções de duas cores (ex.: camuflado preto e vermelho): marque **Usar 2ª cor** no cadastro e o ícone fica dividido nas duas",
    ],
  },
  {
    id: "2026-11-19-permissoes-crud",
    date: "2026-11-19",
    title: "Permissões de ver, criar, editar e apagar",
    items: [
      "Cada área do painel agora tem permissões separadas para **ver**, **criar**, **editar** e **apagar**",
      "No **Editar** de cada patente, setor e gerência, as permissões aparecem numa tabela: uma linha por área, com o botão **Tudo** para marcar a linha inteira",
      "Ninguém perdeu acesso: o que cada cargo já podia fazer foi convertido para o novo formato",
    ],
  },
  {
    id: "2026-11-19-logo-radar",
    date: "2026-11-19",
    title: "Logo novo",
    items: [
      "O painel ganhou o **novo logo da Leviatã**: dragão com LVT no login e no menu, e o dragão ciano no ícone da aba e do app no celular",
      "O **radar de inatividade** saiu do painel",
    ],
  },
  {
    id: "2026-11-13-desligar-permissoes",
    date: "2026-11-13",
    title: "Desligar membros e permissões uma por uma",
    items: [
      "Na ficha do membro, a gerência agora tem o botão **Desligar**: escolha se a pessoa **quis sair** ou foi **expulsa** — nos dois casos ela perde o acesso ao painel",
      "Quem foi desligado pode ser **readmitido** pela própria ficha",
      "As **permissões** ficaram separadas por área: dá para liberar só a lore, só o baú, só as escalações e assim por diante",
      "Ao editar uma patente, setor ou gerência, marque ou desmarque cada permissão — ou use **Marcar todas** em cada grupo",
    ],
  },
  {
    id: "2026-11-13-preto",
    date: "2026-11-13",
    title: "Cards e menu em preto",
    items: ["Os **cards** e o **menu lateral** agora são pretos, com mais contraste no painel"],
  },
  {
    id: "2026-11-13-ajustes-uso",
    date: "2026-11-13",
    title: "Painel mais fácil de usar",
    items: [
      "A **busca do Dossiê** ficou mais visível e ganhou o botão **Buscar**",
      "O navegador não sugere mais seus dados pessoais nos campos de nome, ID, passaporte e placa",
      "Toques no celular respondem mais rápido",
      "Quem usa teclado pode apertar **Tab** para pular o menu e ir direto ao conteúdo",
    ],
  },
  {
    id: "2026-11-09-radar",
    date: "2026-11-09",
    title: "Radar de inatividade e cards novos",
    items: [
      "A gerência agora vê quem está há **7 dias ou mais** sem entregar farm nem responder presença",
      "Quem avisou ausência e quem acabou de entrar não aparecem no radar",
      "Todas as telas ganharam o **novo visual de cards**",
    ],
  },
  {
    id: "2026-11-09-graficos-economia",
    date: "2026-11-09",
    title: "Gráficos na economia",
    items: [
      "**Metas:** veja o progresso de cada membro na semana e quantos bateram a meta nas últimas semanas",
      "**Vendas:** faturamento por semana, para facções e players, e os itens que mais renderam",
      "**Baú:** a gerência acompanha o saldo sujo e limpo dos últimos 30 dias",
    ],
  },
  {
    id: "2026-11-09-inicio-vidro",
    date: "2026-11-09",
    title: "Início de cara nova",
    items: [
      "Os cards do Início agora têm **visual de vidro** com brilho ciano",
      "Os números ficaram em destaque, com um ícone pequeno ao lado de cada nome",
    ],
  },
  {
    id: "2026-11-07-economia-metas",
    date: "2026-11-07",
    title: "Economia aberta para todos e metas mais justas",
    items: [
      "Recrutas, membros e veteranos agora **veem** farm, fabricação, baú, metas, encomendas e vendas (editar continua com as gerências)",
      "Todo mundo pode **entregar farm** no baú — a gerência confere e a entrega conta na sua meta",
      "Quem avisar ausência de **7 dias ou mais** fica dispensado da meta de farm daquela semana",
    ],
  },
  {
    id: "2026-11-07-setores",
    date: "2026-11-07",
    title: "Setores e gerências",
    items: [
      "Patentes agora são **Recruta → Membro → Veterano → Hierarquia**, puxadas dos cargos do Discord",
      "Cada membro tem um **setor**: Vanguarda (Ações), Propulsão (Corrida), Vigília (Investigativa) ou Comércio",
      "**Gerências** (G-Geral, G-Ação, G-Corrida, G-Investigativa, G-Comércio) liberam as ferramentas de cada área",
      "Em Hierarquia dá pra ver quem está em cada setor e quem gerencia; em Membros dá pra filtrar por setor",
    ],
  },
  {
    id: "2026-11-07-visual-vendas",
    date: "2026-11-07",
    title: "Cara nova da Leviatã, vendas e enquetes",
    items: [
      "Logo do dragão no menu e no login, ícone LVT na aba do navegador e ciano da marca em todo o painel",
      "Nova tipografia no clima de GTA: títulos grandes e rótulos condensados",
      "**Vendas** (Economia): registre o que a fac vendeu para outra facção ou para um player — sai do baú e o dinheiro entra na hora",
      "**Enquetes** no Mural: vote direto no aviso (um voto por membro, dá pra trocar)",
      "**Meu registro**: informe nome, número e ID da cidade",
      "Calculadora de fabricação em 3 passos: o que vai fazer → materiais → quantos",
      "Campos de dinheiro e telefone com máscara; mapa abre mostrando a cidade inteira e aproxima até 8×",
      "Painel funciona no celular (dá pra adicionar à tela inicial)",
    ],
  },
  {
    id: "2026-11-06-lancamento",
    date: "2026-11-06",
    title: "Painel da Leviatã no ar",
    items: [
      "Membros, hierarquia, regras, ausências e punições",
      "Lore, facções, guias de farm, fabricação, mural e lives",
      "Mapa com lugares marcados, perímetros, agenda de ações e corridas e escalações",
      "Baú, metas de farm e encomendas",
    ],
  },
];

/** Entradas ainda não anunciadas, da mais nova para a mais antiga. */
export function pendingAnnouncements(entries: ChangelogEntry[], announced: string[]) {
  const done = new Set(announced);
  return entries.filter((e) => !done.has(e.id));
}

/** Texto do embed do Discord (markdown do Discord); com a URL, o título vira link para o painel. */
export function changelogEmbed(entry: ChangelogEntry, panelUrl?: string) {
  const description = entry.items.map((i) => `• ${i}`).join("\n").slice(0, 3900);
  return { title: `🆕 ${entry.title}`, description, ...(panelUrl ? { url: panelUrl.replace(/\/$/, "") } : {}) };
}
