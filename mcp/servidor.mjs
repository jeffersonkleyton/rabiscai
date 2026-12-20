#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod';
import { buscarIcones, categorias, colecoes } from '../src/simbolos/busca.ts';
import { iconeValido } from '../src/simbolos/validar.ts';
import { LIMITES_MAPA, montarMapa } from '../src/operacoes.ts';
import { TIPOS_DESENHO, TIPOS_QUADRO, ehDocumento } from '../src/tipos.ts';
import { blocosParaMarkdown, markdownParaBlocos } from '../src/markdown.ts';

const capivara = process.argv.includes('--capivara');
const site = 'https://fluxos.prismapps.com.br';
const endereco = new URL(capivara ? 'http://127.0.0.1:4330' : process.env.FLUXOS_URL ?? 'http://127.0.0.1:4330');
const URL_BASE = endereco.origin;
const web = URL_BASE === site;
const localSeguro = ['127.0.0.1', 'localhost', '[::1]'].includes(endereco.hostname) && ['http:', 'https:'].includes(endereco.protocol);
if ((!web && !localSeguro) || endereco.href !== URL_BASE + '/') {
  throw Error('FLUXOS_URL deve apontar para o Rabiscaí local ou para ' + site);
}
const chave = capivara ? undefined : process.env.FLUXOS_MCP_TOKEN;
if (chave && !web) throw Error('Para usar a chave web, defina FLUXOS_URL=' + site);
const ORIGEM = capivara ? 'capivara' : web ? 'mcp' : process.env.FLUXOS_ORIGEM ?? 'mcp';
const identificacao = web ? { authorization: 'Bearer ' + chave } : { 'x-fluxos-sessao': process.env.FLUXOS_SESSAO ?? '' };
const local = capivara && (await import('./tucano.mjs')).conectorTucano(
  process.env.FLUXOS_TUCANO_DIR, async (dados) => {
    const res = await fetch('http://127.0.0.1:4330/api/painel', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-origem': 'capivara' },
      body: JSON.stringify(dados), signal: AbortSignal.timeout(3000), redirect: 'error',
    });
    return res.ok;
  },
);
const tela = (r) => r.painel ? `Fluxos [${r.painel}] · ` +
  (r.indisponivel ? 'O arquivo está salvo no Tucano. Abra o Rabiscaí local na porta 4330 e use mostrar_quadro novamente. ' : '') : '';
const concluir = capivara ? ' Ao final, também depois de uma aprovação, use mostrar_quadro com o ID para abrir o painel da conversa.' : '';

const FORMAS = ['retangulo', 'pilula', 'losango', 'circulo', 'paralelogramo', 'nota', 'texto'];
const CORES = ['branco', 'azul', 'verde', 'amarelo', 'laranja', 'rosa', 'lilas', 'cinza'];

async function chamar(caminho, init = {}) {
  if (local) return local(caminho, init);
  if (web && (!chave || !/^[\w-]{43}\.[\w-]{43}$/.test(chave))) {
    throw Error('Gere uma chave em Gerenciar conta → Conectar MCP e defina FLUXOS_MCP_TOKEN.');
  }
  let resposta;
  try {
    resposta = await fetch(`${URL_BASE}${caminho}`, {
      ...init,
      redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-origem': ORIGEM, ...identificacao, ...init.headers },
    });
  } catch {
    if (web) throw new Error('Não foi possível conectar ao site do Rabiscaí. Confira a conexão e tente de novo.');
    throw new Error(`O Rabiscaí não está rodando em ${URL_BASE}. Rode "npm run dev" na pasta do projeto.`);
  }
  const texto = await resposta.text();
  if (web && resposta.status === 401) throw new Error('Chave expirada ou inválida. Gere outra em Gerenciar conta → Conectar MCP.');
  if (!resposta.ok && !resposta.headers.get('content-type')?.includes('application/json')) throw new Error('O Rabiscaí respondeu com HTTP ' + resposta.status);
  const corpo = texto ? JSON.parse(texto) : undefined;
  if (!resposta.ok) throw new Error(corpo?.erro ?? `HTTP ${resposta.status}`);
  return corpo;
}

const quadroId = z.string().regex(/^[a-z0-9-]{1,64}$/);
const docId = quadroId.describe('ID do documento');
const ehDoc = (q) => ehDocumento(q.tipo);
// A pasta da equipe não tem revisão; a data da última gravação faz esse papel.
const revisaoDe = (q) => q.versao ?? q.atualizadoEm;
const naoEhDoc = (q) => Error(`"${q.nome}" é um documento. Use ler_documento para ler e editar_documento para mudar.`);
const enviar = (id, operacoes) =>
  chamar(`/api/quadros/${quadroId.parse(id)}/operacoes`, { method: 'POST', body: JSON.stringify({ operacoes }) });

// Traços à mão: o agente não desenha, mas precisa saber quantos são, onde estão e como apagar.
const MAX_TRACOS = 40;
function ondeEsta(t, formas) {
  const cx = t.position.x + t.width / 2, cy = t.position.y + t.height / 2;
  let perto, menor = Infinity;
  for (const f of formas) {
    const dx = Math.max(f.position.x - cx, 0, cx - f.position.x - f.width);
    const dy = Math.max(f.position.y - cy, 0, cy - f.position.y - f.height);
    if (Math.hypot(dx, dy) < menor) { menor = Math.hypot(dx, dy); perto = f; }
  }
  if (!perto || menor > 200) return '';
  return (menor === 0 ? ' | sobre ' : ' | perto de ') + `${perto.id} "${(perto.data.texto || perto.data.icone || perto.data.forma).replace(/\n/g, ' / ').slice(0, 40)}"`;
}

function descrever(q) {
  const so = q.nodes.filter((n) => n.type === 'forma');
  const riscos = q.nodes.filter((n) => n.type === 'traco');
  const tracos = riscos.slice(0, MAX_TRACOS).map((n) =>
    `- ${n.id} | ${n.data.marca ? 'marca-texto' : 'caneta'} ${n.data.cor} | x=${Math.round(n.position.x)} y=${Math.round(n.position.y)} ${Math.round(n.width)}x${Math.round(n.height)}${ondeEsta(n, so)}`);
  if (riscos.length > MAX_TRACOS) tracos.push(`- … e mais ${riscos.length - MAX_TRACOS}`);
  const formas = so.map((n) => {
    const { texto, forma, cor, icone } = n.data;
    return `- ${n.id} | ${forma} | ${cor} | ${icone ?? '–'} | "${texto.replace(/\n/g, ' / ')}" | x=${Math.round(n.position.x)} y=${Math.round(n.position.y)} ${n.width}x${n.height}`;
  });
  const setas = q.edges.map((e) => {
    const extras = [e.data?.texto ? `"${e.data.texto}"` : '', e.data?.tracejada ? 'tracejada' : ''].filter(Boolean).join(' ');
    return `- ${e.id}: ${e.source} -> ${e.target}${extras ? ` ${extras}` : ''}`;
  });
  return [
    `Quadro "${q.nome}" (id ${q.id}) · ${TIPOS_QUADRO[q.tipo ?? 'fluxo'].nome}`,
    `Formas (${formas.length}): id | forma | cor | ícone | texto | posição e tamanho`,
    ...(formas.length ? formas : ['(nenhuma)']),
    `Setas (${setas.length}):`,
    ...(setas.length ? setas : ['(nenhuma)']),
    ...(riscos.length ? [`Traços à mão (${riscos.length}). Para tirar um, use apagar com o id dele:`, ...tracos] : []),
  ].join('\n');
}

const resumoDeMudanca = (r) => {
  const contagem = {};
  for (const op of r.operacoes) contagem[op.tipo] = (contagem[op.tipo] ?? 0) + 1;
  const partes = Object.entries(contagem).map(([t, n]) => `${t}: ${n}`);
  const criados = r.operacoes.filter((o) => o.tipo === 'criar_forma' || o.tipo === 'ligar').map((o) => o.id);
  return tela(r) + `Feito (${partes.join(', ') || 'nada'}).${criados.length ? ` Ids: ${criados.join(', ')}` : ''}`;
};

const texto = (t) => ({ content: [{ type: 'text', text: t }] });
const seguro = (fn) => async (args) => {
  try {
    return await fn(args);
  } catch (e) {
    return { ...texto(`Erro: ${e.message}`), isError: true };
  }
};

const forma = z.enum(FORMAS).describe(
  'pilula = início/fim, retangulo = passo, losango = decisão, paralelogramo = entrada/saída, nota = comentário, circulo = conector, texto = rótulo solto',
);
const cor = z.enum(CORES);
const icone = z.string().max(96).refine(iconeValido, 'Ícone desconhecido. Use buscar_icones.').describe(
  'ID da biblioteca, como people, swarm, computers, bot ou database. Use buscar_icones para outros IDs. Com forma texto, fica sem moldura.',
);

const operacao = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('criar_forma'),
    id: z.string().optional().describe('id legível; se já existir, a forma é substituída'),
    texto: z.string().optional(),
    forma: forma.optional(),
    cor: cor.optional(),
    icone: icone.optional(),
    x: z.number().optional().describe('sem x/y, a forma é posicionada sozinha'),
    y: z.number().optional(),
    largura: z.number().optional(),
    altura: z.number().optional(),
    ligar_de: z.string().optional().describe('id de uma forma: cria a seta dela até esta e põe esta logo abaixo'),
    texto_seta: z.string().optional(),
  }),
  z.object({
    tipo: z.literal('editar_forma'),
    id: z.string(),
    texto: z.string().optional(),
    forma: forma.optional(),
    cor: cor.optional(),
    icone: icone.nullable().optional().describe('ID de buscar_icones. Envie null para retirar o ícone. Omitir preserva o atual.'),
    x: z.number().optional(),
    y: z.number().optional(),
    largura: z.number().optional(),
    altura: z.number().optional(),
  }),
  z.object({
    tipo: z.literal('ligar'),
    id: z.string().optional(),
    de: z.string(),
    para: z.string(),
    texto: z.string().optional(),
    tracejada: z.boolean().optional(),
  }),
  z.object({ tipo: z.literal('editar_seta'), id: z.string(), texto: z.string().optional(), tracejada: z.boolean().optional() }),
  z.object({ tipo: z.literal('apagar'), ids: z.array(z.string()).describe('formas, setas e/ou traços à mão; apagar forma leva as setas dela') }),
  z.object({ tipo: z.literal('renomear'), nome: z.string() }),
  z.object({ tipo: z.literal('organizar'), direcao: z.enum(['baixo', 'direita']).optional() }),
]);

const ramo = z.object({
  texto: z.string().min(1).max(200),
  icone: icone.optional(),
  cor: cor.optional().describe('sem cor, o ramo de primeiro nível ganha a próxima da paleta e os filhos herdam a do pai'),
  get filhos() { return z.array(ramo).max(LIMITES_MAPA.formas).optional(); },
});

const escolha = 'O Rabiscaí guarda três tipos de item. Fluxograma (montar_fluxo): etapas em ordem, decisões, processos, sistemas, quem faz o quê. ' +
  'Mapa mental (montar_mapa): um tema central que se abre em ideias e subtópicos, sem ordem nem condições, como brainstorm, resumo de um assunto, plano de estudo ou pauta. ' +
  'Documento (criar_documento): texto corrido para ler, como notas de reunião, ata, especificação, roteiro, checklist ou um resumo com tabelas. ' +
  'Se há sequência ou decisão, use fluxograma. Se a ideia é ver o assunto de relance, mapa mental. Se é para ler ou guardar texto, documento. ' +
  'Para mexer num mapa existente use aplicar (criar_forma com ligar_de e depois organizar). Documentos se leem e se escrevem em Markdown com ler_documento e editar_documento. ' +
  'A pessoa também rabisca à mão. Nos quadros, ler_quadro lista os traços e apagar aceita o id deles. organizar e montar_mapa não movem traços. ' +
  'Num documento, um desenho aparece como a linha <!-- rabisco:ID -->. Ao substituir o texto, mantenha a linha onde o desenho deve ficar; sem ela, o desenho sai do documento.';
const servidor = new McpServer({ name: 'fluxos', version: '0.6.0' }, {
  instructions: escolha + (capivara ? ' Ao desenhar, use criar_quadro e montar_fluxo ou montar_mapa. Mostre o quadro com mostrar_quadro ao concluir, inclusive depois de uma aprovação. Os quadros ficam na pasta da equipe. A referência entre colchetes é do painel, não a copie para o chat. O painel não mostra documentos: resuma o documento no chat.' : ''),
});

servidor.registerTool('buscar_icones', {
  description: 'Pesquisa a biblioteca local em português ou inglês. Use os IDs retornados em montar_fluxo ou aplicar. Sem termo mostra sugestões.',
  annotations: { readOnlyHint: true },
  inputSchema: {
    termo: z.string().max(100).optional(),
    categoria: z.enum(Object.keys(categorias)).optional(),
    colecao: z.enum(colecoes).optional(),
    limite: z.number().int().min(1).max(50).optional(),
    inicio: z.number().int().min(0).optional(),
  },
}, seguro(async ({ termo, categoria, colecao, limite = 12, inicio = 0 }) => {
  const lista = buscarIcones(termo, categoria, colecao);
  const icones = lista.slice(inicio, inicio + limite).map(({ id, nome, colecao }) => ({ id, nome, colecao }));
  return texto(JSON.stringify({ total: lista.length, icones }));
}));

servidor.registerTool(
  'listar_quadros',
  { description: 'Lista os quadros do Rabiscaí e identifica o último aberto.', annotations: { readOnlyHint: true }, inputSchema: {} },
  seguro(async () => {
    const [lista, aberto] = await Promise.all([chamar('/api/quadros'), chamar('/api/aberto')]);
    if (!lista.length) return texto('Nenhum quadro ainda. Use criar_quadro.');
    return texto(
      lista.map((q) => `- ${q.id} | ${q.nome} | ${TIPOS_QUADRO[q.tipo ?? 'fluxo'].nome} | ${q.armazenamento}${q.pastaId ? ' | pasta ' + q.pastaId : ''}${q.id === aberto.quadroId ? ' (aberto na tela)' : ''}`).join('\n'),
    );
  }),
);

servidor.registerTool(
  'ler_quadro',
  {
    description: 'Lê um quadro: formas (id, forma, cor, ícone, texto, posição), setas e traços à mão. Sem quadro_id, lê o que está aberto na tela.',
    annotations: { readOnlyHint: true },
    inputSchema: { quadro_id: quadroId.optional() },
  },
  seguro(async ({ quadro_id }) => {
    const id = quadro_id ?? (await chamar('/api/aberto')).quadroId;
    if (!id) return texto('Nenhum quadro aberto na tela. Use listar_quadros.');
    const q = await chamar(`/api/quadros/${id}`);
    if (ehDoc(q)) throw naoEhDoc(q);
    return texto(descrever(q));
  }),
);

servidor.registerTool(
  'criar_quadro',
  {
    description: 'Cria um quadro de desenho vazio e, por padrão, abre na tela. tipo mapa cria um mapa mental; o padrão é fluxograma. Para notas e texto, use criar_documento.' + concluir,
    inputSchema: { nome: z.string(), abrir: z.boolean().optional(), pasta_id: quadroId.optional(), tipo: z.enum(TIPOS_DESENHO).optional() },
  },
  seguro(async ({ nome, abrir, pasta_id, tipo }) => {
    const q = await chamar('/api/quadros', { method: 'POST', body: JSON.stringify({ nome, tipo, abrir: abrir ?? true, pastaId: pasta_id }) });
    return texto((abrir === false ? '' : tela(q)) + `Quadro criado: ${q.id} ("${q.nome}") · ${q.armazenamento}`);
  }),
);

servidor.registerTool('mostrar_quadro', {
  description: capivara
    ? 'Mostra o fluxo ou mapa mental no painel ao lado da conversa. Use ao terminar de montar ou editar e quando pedirem para vê-lo. Documentos não aparecem no painel.'
    : 'Abre um quadro ou documento na tela do Rabiscaí. Use ao terminar e quando pedirem para vê-lo.',
  annotations: { readOnlyHint: true },
  inputSchema: { quadro_id: quadroId },
}, seguro(async ({ quadro_id }) => {
  const r = await chamar(`/api/quadros/${quadro_id}/mostrar`, { method: 'POST', body: '{}' });
  return texto(tela(r) + (r.indisponivel ? `Quadro: ${r.nome}` : `Quadro em exibição: ${r.nome}`));
}));

servidor.registerTool('listar_pastas', {
  description: 'Lista as pastas de quadros disponíveis.', annotations: { readOnlyHint: true }, inputSchema: {},
}, seguro(async () => texto(JSON.stringify(await chamar('/api/pastas')))));

servidor.registerTool('criar_pasta', {
  description: 'Cria uma pasta na biblioteca atual.', inputSchema: { nome: z.string().min(1).max(80) },
}, seguro(async ({ nome }) => texto(JSON.stringify(await chamar('/api/pastas', { method: 'POST', body: JSON.stringify({ nome }) })))));

servidor.registerTool('mover_quadro', {
  description: 'Move um quadro na biblioteca atual. Omitir pasta_id move para a raiz.',
  inputSchema: { quadro_id: quadroId, pasta_id: quadroId.optional() },
}, seguro(async ({ quadro_id, pasta_id }) => {
  const q = await chamar(`/api/quadros/${quadro_id}/mover`, { method: 'POST', body: JSON.stringify({ pastaId: pasta_id }) });
  return texto(`Quadro movido: ${q.nome}.`);
}));

servidor.registerTool(
  'montar_fluxo',
  {
    description:
      'Monta um fluxo inteiro de uma vez: cria (ou substitui pelo id) os passos, liga e organiza tudo automaticamente. Use icone nos passos para representar pessoas, máquinas ou serviços. Sem texto e sem forma, o ícone fica solto.' + concluir,
    inputSchema: {
      quadro_id: quadroId,
      passos: z.array(
        z.object({ id: z.string(), texto: z.string().optional(), forma: forma.optional(), cor: cor.optional(), icone: icone.optional() }),
      ),
      ligacoes: z.array(
        z.object({ de: z.string(), para: z.string(), texto: z.string().optional(), tracejada: z.boolean().optional() }),
      ),
      direcao: z.enum(['baixo', 'direita']).optional().describe('padrão: baixo'),
    },
  },
  seguro(async ({ quadro_id, passos, ligacoes, direcao }) => {
    const operacoes = [
      ...passos.map((p) => ({ tipo: 'criar_forma', ...p, x: 0, y: 0 })),
      ...ligacoes.map((l) => ({ tipo: 'ligar', id: `seta-${l.de}-${l.para}`, ...l })),
      { tipo: 'organizar', direcao: direcao ?? 'baixo' },
    ];
    return texto(resumoDeMudanca(await enviar(quadro_id, operacoes)));
  }),
);

servidor.registerTool(
  'montar_mapa',
  {
    description:
      `Monta um mapa mental inteiro: tema central no meio e ramos para os dois lados, com cores por ramo e layout automático. ` +
      `Sem quadro_id cria um quadro novo e abre na tela. Num quadro de mapa que já tem conteúdo, substitui o mapa inteiro e mantém os traços à mão. ` +
      `Recusa quadros de fluxograma com conteúdo. Até ${LIMITES_MAPA.niveis} níveis e ${LIMITES_MAPA.formas} formas. ` +
      `Os ids criados são centro, r1, r2, r1-1, r1-2 e assim por diante.` + concluir,
    inputSchema: {
      quadro_id: quadroId.optional(),
      centro: z.string().min(1).max(200).describe('tema central'),
      ramos: z.array(ramo).min(1).max(LIMITES_MAPA.formas),
    },
  },
  seguro(async ({ quadro_id, centro, ramos }) => {
    const atual = quadro_id && await chamar(`/api/quadros/${quadroId.parse(quadro_id)}`);
    if (atual && ehDoc(atual)) throw naoEhDoc(atual);
    const atuais = atual ? atual.nodes.filter((n) => n.type === 'forma').map((n) => n.id) : [];
    const operacoes = montarMapa(centro, ramos, atuais);
    const id = quadro_id ?? (await chamar('/api/quadros', { method: 'POST', body: JSON.stringify({ nome: centro, tipo: 'mapa', abrir: true }) })).id;
    const r = await enviar(id, operacoes);
    return texto(`Mapa mental no quadro ${id}. ` + resumoDeMudanca(r));
  }),
);

servidor.registerTool(
  'aplicar',
  {
    description:
      'Aplica uma lista de mudanças num quadro, em ordem e de uma vez: criar_forma, editar_forma, ligar, editar_seta, apagar, renomear, organizar. Se uma falhar, nada é aplicado.' + concluir,
    inputSchema: { quadro_id: quadroId, operacoes: z.array(operacao).min(1) },
  },
  seguro(async ({ quadro_id, operacoes }) => texto(resumoDeMudanca(await enviar(quadro_id, operacoes)))),
);

servidor.registerTool(
  'organizar',
  {
    description: 'Reorganiza todas as formas do quadro automaticamente, de cima para baixo ou da esquerda para a direita. Num mapa mental, refaz o mapa em volta do tema central e ignora a direção.' + concluir,
    inputSchema: { quadro_id: quadroId, direcao: z.enum(['baixo', 'direita']).optional() },
  },
  seguro(async ({ quadro_id, direcao }) =>
    texto(resumoDeMudanca(await enviar(quadro_id, [{ tipo: 'organizar', direcao: direcao ?? 'baixo' }]))),
  ),
);

const markdownAceito = 'Markdown: # a ### para títulos, listas com - ou 1., tarefas com - [ ] e - [x], > citação, ``` para código, --- divisor, ' +
  'tabelas com |, ![legenda](https://...) para imagem e <details><summary>título</summary> ... </details> para um bloco que abre e fecha. ' +
  'Negrito **assim**, itálico _assim_, ~~riscado~~, <u>sublinhado</u>, `código` e [links](https://...).';
const mudouAntes = 'O documento mudou depois da sua leitura (outra tela ou outro agente). Use ler_documento de novo e refaça a edição sobre a versão nova.';

async function lerDocumento(id) {
  const q = await chamar(`/api/quadros/${docId.parse(id)}`);
  if (!ehDoc(q)) throw Error(`"${q.nome}" é um ${TIPOS_QUADRO[q.tipo ?? 'fluxo'].nome}. Use ler_quadro.`);
  return q;
}

servidor.registerTool('criar_documento', {
  description: 'Cria um documento (página de notas) e abre na tela. O conteúdo vem em Markdown. ' + markdownAceito,
  inputSchema: { nome: z.string().min(1).max(180), markdown: z.string().max(1_000_000).optional(), pasta_id: quadroId.optional() },
}, seguro(async ({ nome, markdown, pasta_id }) => {
  const blocos = markdown ? markdownParaBlocos(markdown) : [];
  const q = await chamar('/api/quadros', { method: 'POST', body: JSON.stringify({ nome, tipo: 'doc', blocos, abrir: true, pastaId: pasta_id }) });
  return texto(`Documento criado: ${q.id} ("${q.nome}") · ${q.armazenamento} · revisão ${revisaoDe(q)}`);
}));

servidor.registerTool('ler_documento', {
  description: 'Lê um documento em Markdown, com a revisão atual. Sem quadro_id, lê o que está aberto na tela. Cores e alinhamento não aparecem no Markdown. Cada desenho à mão aparece como <!-- rabisco:ID -->.',
  annotations: { readOnlyHint: true },
  inputSchema: { quadro_id: docId.optional() },
}, seguro(async ({ quadro_id }) => {
  const id = quadro_id ?? (await chamar('/api/aberto')).quadroId;
  if (!id) return texto('Nenhum documento aberto na tela. Use listar_quadros.');
  const q = await lerDocumento(id);
  const corpo = blocosParaMarkdown(q.blocos ?? []);
  return texto(`Documento "${q.nome}" (id ${q.id}) · revisão ${revisaoDe(q)}\n\n${corpo || '(vazio)'}`);
}));

servidor.registerTool('editar_documento', {
  description: 'Muda o texto de um documento. modo acrescentar põe o Markdown no fim e preserva o que já existe. ' +
    'modo substituir troca o documento inteiro e exige a revisão devolvida por ler_documento, para não apagar o que alguém escreveu depois da leitura. ' +
    'Ao substituir, cada linha <!-- rabisco:ID --> mantida traz o desenho de volta naquele lugar; tirar a linha tira o desenho. No modo acrescentar, essas linhas são ignoradas. ' +
    markdownAceito,
  inputSchema: {
    quadro_id: docId,
    markdown: z.string().max(1_000_000),
    modo: z.enum(['substituir', 'acrescentar']),
    revisao: z.string().max(200).optional().describe('revisão lida em ler_documento; obrigatória para substituir'),
  },
}, seguro(async ({ quadro_id, markdown, modo, revisao }) => {
  if (modo === 'substituir' && !revisao) throw Error('Para substituir, leia com ler_documento e envie a revisão devolvida.');
  const q = await lerDocumento(quadro_id);
  if (revisao && revisao !== revisaoDe(q)) throw Error(mudouAntes);
  const novos = markdownParaBlocos(markdown, modo === 'substituir' ? q.blocos ?? [] : []);
  const blocos = modo === 'acrescentar' ? [...(q.blocos ?? []), ...novos] : novos;
  try {
    const r = await chamar(`/api/quadros/${q.id}/blocos`, { method: 'POST', body: JSON.stringify({ blocos, versao: revisaoDe(q) }) });
    return texto(`Documento atualizado: "${r.nome}" · ${novos.length} blocos ${modo === 'acrescentar' ? 'acrescentados' : 'no lugar do texto anterior'} · revisão ${revisaoDe(r)}`);
  } catch (e) {
    if (/mudou/.test(e.message)) throw Error(mudouAntes);
    throw e;
  }
}));

await servidor.connect(new StdioServerTransport());
