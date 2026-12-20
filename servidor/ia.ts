import { spawn } from 'node:child_process';
import path from 'node:path';
import type { Espaco } from './espaco.ts';

const RAIZ = path.resolve(import.meta.dirname, '..');
const MODELO = process.env.FLUXOS_MODELO ?? 'sonnet';
const LIMITE_MS = 5 * 60 * 1000;

const sessoes = new Map<string, string>();
const rodando = new Set<string>();

const AVISOS: Record<string, string> = {
  ler_quadro: 'Lendo o quadro…',
  buscar_icones: 'Escolhendo ícones…',
  montar_fluxo: 'Montando o fluxo…',
  montar_mapa: 'Montando o mapa…',
  aplicar: 'Desenhando…',
  organizar: 'Organizando…',
  criar_documento: 'Escrevendo o documento…',
  ler_documento: 'Lendo o documento…',
  editar_documento: 'Escrevendo…',
};

const instrucoes = (id: string, nome: string) => `Você é a IA do Rabiscaí, um editor de fluxogramas, mapas mentais e documentos com traço de rabisco.
A pessoa está vendo o quadro "${nome}" (quadro_id: ${id}). Cada mudança sua aparece na tela dela na hora.
- Comece com ler_quadro, a não ser que já tenha lido nesta conversa e nada tenha mudado. Ele diz se o quadro é fluxograma ou mapa mental.
- Fluxograma quando há etapas em ordem, decisões ou responsáveis. Mapa mental quando há um tema central que se abre em ideias, sem ordem: brainstorm, resumo de assunto, plano de estudo. Documento quando o pedido é texto para ler ou guardar: notas, ata, especificação, roteiro, checklist, tabela.
- Documento: criar_documento com o conteúdo em Markdown. Para mudar um documento, ler_documento e depois editar_documento (acrescentar no fim, ou substituir com a revisão lida). Ferramentas de desenho recusam documentos.
- Fluxo novo ou trecho grande: montar_fluxo. Mapa mental: montar_mapa com quadro_id ${id} se o quadro estiver vazio ou já for mapa; se for um fluxograma com conteúdo, omita quadro_id para criar outro quadro.
- Ajustes: aplicar, juntando várias operações numa chamada só. Num mapa, novos ramos usam criar_forma com ligar_de e terminam com organizar.
- Ids curtos e legíveis nas formas (inicio, cadastro, valida-email).
- Formas: pilula = início/fim, retangulo = passo, losango = decisão (setas de saída com "sim"/"não"), paralelogramo = entrada/saída de dados, nota = comentário, circulo = conector, texto = rótulo solto.
- Use buscar_icones em português ou inglês para escolher símbolos representativos. Em montar_fluxo ou aplicar use icone com um ID exato, por exemplo people, swarm, bot, computers ou database. Sem forma nem texto ele fica solto. Para uma legenda sem moldura use forma texto. Em editar_forma preserve o ícone ao omitir o campo, retire com null.
- Cores com sentido: verde início/sucesso, rosa erro, amarelo decisão, azul sistema, lilas ação da pessoa, laranja atenção, cinza secundário, branco padrão. No mapa mental, omita cor: cada ramo ganha a sua e os filhos herdam.
- Textos curtos (até 6 palavras), em português.
- Ao terminar, responda em uma frase curta o que mudou. Sem listas, sem markdown.`;

function nomeDaFerramenta(nome: string) {
  return nome.replace(/^mcp__fluxos__/, '');
}

export function pedirIa(espaco: Espaco, quadroId: string, pedido: string) {
  const chave = espaco.chave + ':' + quadroId;
  if (rodando.has(chave)) return false;
  rodando.add(chave);
  void executar(espaco, chave, quadroId, pedido).catch(() => {
    espaco.eventos.emitir({ tipo: 'ia', quadroId, estado: 'erro', texto: 'Não consegui acessar o quadro ou iniciar a IA.' });
  }).finally(() => rodando.delete(chave));
  return true;
}

async function executar(espaco: Espaco, chave: string, quadroId: string, pedido: string) {
  const avisar = (estado: 'pensando' | 'trabalhando' | 'pronto' | 'erro', texto: string) =>
    espaco.eventos.emitir({ tipo: 'ia', quadroId, estado, texto });
  avisar('pensando', 'Pensando…');

  const quadro = await espaco.ler(quadroId);
  const mcp = {
    mcpServers: {
      fluxos: {
        command: process.execPath,
        args: [path.join(RAIZ, 'mcp', 'servidor.mjs')],
        env: { FLUXOS_URL: `http://127.0.0.1:${process.env.FLUXOS_PORTA ?? 4330}`, FLUXOS_ORIGEM: 'ia', FLUXOS_SESSAO: espaco.chave },
      },
    },
  };
  const sessao = sessoes.get(chave);
  const args = [
    '-p',
    pedido,
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    MODELO,
    '--mcp-config',
    JSON.stringify(mcp),
    '--strict-mcp-config',
    '--tools',
    '',
    '--allowedTools',
    'mcp__fluxos',
    '--setting-sources',
    'project',
    '--disable-slash-commands',
    '--append-system-prompt',
    instrucoes(quadroId, quadro?.nome ?? 'Sem título'),
    ...(sessao ? ['--resume', sessao] : []),
  ];
  const env = { ...process.env };
  delete env.FLUXOS_GOOGLE_CLIENT_SECRET;
  delete env.FLUXOS_GOOGLE_CREDENTIALS;
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;

  const filho = spawn(process.env.FLUXOS_CLAUDE ?? 'claude', args, { cwd: RAIZ, env, stdio: ['ignore', 'pipe', 'pipe'] });
  filho.on('error', () => { falhou = true; });
  const limite = setTimeout(() => filho.kill('SIGTERM'), LIMITE_MS);
  let resto = '';
  let resposta = '';
  let falhou = false;
  let erros = '';

  filho.stderr.on('data', (d) => (erros += d));
  filho.stdout.on('data', (d) => {
    resto += d;
    const linhas = resto.split('\n');
    resto = linhas.pop() ?? '';
    for (const linha of linhas) {
      if (!linha.trim()) continue;
      let msg: any;
      try {
        msg = JSON.parse(linha);
      } catch {
        continue;
      }
      if (msg.session_id) sessoes.set(chave, msg.session_id);
      if (msg.type === 'assistant') {
        for (const parte of msg.message?.content ?? []) {
          if (parte.type === 'tool_use') avisar('trabalhando', AVISOS[nomeDaFerramenta(parte.name)] ?? 'Trabalhando…');
        }
      }
      if (msg.type === 'result') {
        resposta = String(msg.result ?? '').trim();
        falhou = !!msg.is_error;
      }
    }
  });

  await new Promise<void>((resolve) => filho.on('close', () => resolve()));
  clearTimeout(limite);
  if (falhou || !resposta) {
    console.error('[fluxos] IA falhou:', resposta || erros.slice(-2000));
    sessoes.delete(chave);
    avisar('erro', resposta || 'A IA não respondeu. Veja o terminal do Fluxos.');
  } else {
    avisar('pronto', resposta);
  }
}
