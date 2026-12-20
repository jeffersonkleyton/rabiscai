import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState, type DragEvent } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { api, type Sessao } from './api';
import { assinar } from './eventos';
import { Editor, type ControleEditor } from './Editor';
import { PanelLeftOpen, X, FolderOpen, FileUp, Workflow, LoaderCircle, LogIn } from 'lucide-react';
import { Lateral, type Acao } from './Biblioteca';
import { Entrada, type Etapa } from './Entrada';
import { guardar, modoDa, podeGuardar } from './lugares';
import { ITENS } from './itens';
import { Acoes } from './Acoes';
import { ConectarMcp, Privacidade } from './ContaWeb';
import { erroDe, lerArquivo } from './Controles';
import { escolherArquivo, cancelou, limite, markdown, prepararImportacao, vinculo, type Arquivos, type ArquivoAberto } from './arquivos';
import type { Op } from './operacoes';
import { TIPO_IDS, ehDesenho, resumir, type Quadro, type QuadroResumo, type Biblioteca, type Pasta, type TipoQuadro } from './tipos';

// O editor de texto só carrega quando um documento abre; quem usa só os desenhos não baixa esse código.
const EditorDocumento = lazy(() => import('./EditorDocumento').then(m => ({ default: m.EditorDocumento })));

/** Uma imagem solta dentro do documento é do editor de texto, não um arquivo para abrir. */
const imagemNoDocumento = (e: DragEvent) => !!(e.target as Element).closest?.('.bn-container') &&
  [...e.dataTransfer.items].every(i => i.kind === 'file' && i.type.startsWith('image/'));

/** Tira do quadro o que as operações criaram, para a tela construir isso na frente da pessoa. */
function semOQueFoiCriado(q: Quadro, ops: Op[]): Quadro {
  const criados = new Set(ops.flatMap((o) => (o.tipo === 'criar_forma' || o.tipo === 'ligar' ? [o.id] : [])));
  if (!criados.size) return q;
  const nodes = q.nodes.filter((n) => !criados.has(n.id));
  const restantes = new Set(nodes.map((n) => n.id));
  const edges = q.edges.filter((e) => !criados.has(e.id) && restantes.has(e.source) && restantes.has(e.target));
  return { ...q, nodes, edges };
}

const idDaUrl = () => /^#\/([a-z0-9-]{1,64})$/.exec(location.hash)?.[1] ?? null;
const estreita = matchMedia('(max-width: 860px)');
const retorno = new URLSearchParams(location.search).get('google');
const avisos: Record<string, string> = {
  ok: 'Google Drive conectado. Novos fluxos serão salvos na pasta Fluxos.',
  senha: 'Você entrou com o Google e apagamos a senha antiga desta conta. Para usar senha de novo, peça uma nova em "Esqueci minha senha".',
  outra: 'Este e-mail já está ligado a outra conta Google.',
  repetir: 'Não deu para concluir o login com o Google. Tente de novo.',
  expirou: 'A tentativa de login expirou. Entre novamente.',
  cancelado: 'Login cancelado. O rascunho continua disponível nesta sessão.',
  permissao: 'Autorize o acesso aos arquivos do Rabiscaí e confira se a API do Drive está ativa.',
  falhou: 'Não foi possível conectar o Drive. Confira sua conta e tente novamente.',
};
const entrou = retorno === 'ok' || retorno === 'senha';
if (retorno) history.replaceState(null, '', '/' + location.hash);

// O token sai do endereço antes de qualquer outra coisa, para não ficar no histórico.
const token = /^#redefinir=([\w-]{43})$/.exec(location.hash)?.[1] ?? null;
if (token) history.replaceState(null, '', '/');

// Em desenvolvimento o Google volta para a raiz, porque o cliente de desktop só aceita endereço de loopback.
if (import.meta.env.DEV && import.meta.env.VITE_FLUXOS_WEB && location.pathname === '/') {
  const busca = new URLSearchParams(location.search);
  if (busca.has('state') && (busca.has('code') || busca.has('error'))) location.replace('/api/google/retorno' + location.search);
}

/** Quem escolheu usar sem conta não vê a tela de entrada até entrar ou sair. */
const SEM_CONTA = 'rabiscai-sem-conta';
if (entrou) localStorage.removeItem(SEM_CONTA);
/** O rascunho que a pessoa quis salvar antes de entrar. */
const SALVAR_DEPOIS = 'salvar-depois';

// O primeiro pedido estabelece o cookie antes de abrir a lista e os eventos em paralelo.
let inicio: Promise<Sessao> | undefined;
const vazia: Biblioteca = { pastas: [], quadros: [] };

export function App() {
  const [biblioteca, definir] = useState<Biblioteca>(vazia);
  const [sessao, autenticar] = useState<Sessao>();
  const [idAtual, setIdAtual] = useState<string | null>(null);
  const [quadro, setQuadro] = useState<Quadro | null>(null);
  const [lateral, abrirLateral] = useState(!estreita.matches);
  const [aviso, avisar] = useState(retorno ? avisos[retorno] ?? '' : '');
  const [etapa, abrirEntrada] = useState<Etapa | null>(token ? 'redefinir' : location.pathname === '/login' ? 'entrar' : null);
  const [semConta, usarSemConta] = useState(() => localStorage.getItem(SEM_CONTA) === '1');
  /** Um link para item da conta aberto sem login espera a pessoa entrar. */
  const pendente = useRef<string | null>(null);
  useEffect(() => {
    if (aviso !== avisos.ok) return;
    const t = setTimeout(() => avisar(''), 5500);
    return () => clearTimeout(t);
  }, [aviso]);
  const [ocupado, ocupar] = useState(false);
  const [arrastando, arrastar] = useState(false);
  const [arquivos] = useState<Arquivos>(() => new Map());
  const seletorArquivo = useRef<HTMLInputElement>(null);
  const [iniciando, iniciar] = useState(true);
  const [desconectado, desconectar] = useState(false);
  const [acao, agir] = useState<Acao>();
  const [contaWeb, gerenciar] = useState<'mcp' | 'privacidade'>();
  const [reabrir, recarregar] = useState(0);
  const sequencia = useRef(0);
  const editor = useRef<ControleEditor>(null);
  const pendentes = useRef(new Map<string, { operacoes: Op[]; versao: string }>());
  const editorAberto = useRef<string | null>(null);
  const atual = useRef<string | null>(null);
  const comeco = useRef<string | null>(null);
  const pegarComeco = useCallback((id: string) => {
    const sim = comeco.current === id;
    if (sim) comeco.current = null;
    return sim;
  }, []);
  const pegarPendentes = useCallback((id: string) => {
    editorAberto.current = id;
    const lote = pendentes.current.get(id);
    pendentes.current.delete(id);
    return lote;
  }, []);

  const reabrirAtual = useCallback(() => {
    // Remontar só depois de buscar o documento. Uma cópia temporária pode ter o mesmo ID do original.
    editorAberto.current = null;
    setQuadro(null);
    recarregar(n => n + 1);
  }, []);

  const selecionar = useCallback((id: string | null, substituir = false) => {
    if (estreita.matches) abrirLateral(false);
    if (atual.current !== id) {
      editorAberto.current = null;
      atual.current = id;
      setIdAtual(id);
    }
    const url = id ? '/#/' + id : '/';
    if (location.pathname + location.hash !== url) history[substituir ? 'replaceState' : 'pushState'](null, '', url);
  }, []);

  const salvarAntes = useCallback(async () => (await editor.current?.salvar()) ?? true, []);
  const trocar = useCallback(async (id: string | null) => {
    if (id === atual.current || await salvarAntes()) selecionar(id);
    else selecionar(atual.current, true);
  }, [selecionar, salvarAntes]);

  const atualizar = useCallback(async () => {
    const ordem = ++sequencia.current;
    const b = await api.listar();
    if (ordem === sequencia.current) definir(b);
    return b;
  }, []);
  const falha = useCallback((e: unknown) => avisar(erroDe(e)), []);

  useEffect(() => {
    let ativo = true;
    let cancelar: (() => void) | undefined;
    const carregar = async () => {
      const s = await (inicio ??= api.sessao());
      if (!ativo) return;
      autenticar(s);
      cancelar = assinar(ev => {
        if (ev.tipo === 'desconectado') desconectar(true);
        if (ev.tipo === 'sessao' || ev.tipo === 'reconectado') {
          desconectar(false);
          void api.sessao().then(async nova => {
            autenticar(nova);
            if (!nova.conta) gerenciar(undefined);
            const b = await atualizar();
            if ((ev.tipo === 'sessao' || nova.web) && atual.current && !b.aviso && !b.quadros.some(q => q.id === atual.current)) {
              selecionar(b.quadros[0]?.id ?? null, true);
            }
          }).catch(falha);
        }
        if (ev.tipo === 'lista') void atualizar().catch(falha);
        if (ev.tipo === 'abrir') void trocar(ev.quadroId);
        if (ev.tipo === 'operacoes' && editorAberto.current !== ev.quadroId) {
          const anteriores = pendentes.current.get(ev.quadroId)?.operacoes ?? [];
          pendentes.current.set(ev.quadroId, { operacoes: [...anteriores, ...ev.operacoes], versao: ev.versao });
          void trocar(ev.quadroId);
        }
      });
      const b = await atualizar();
      if (!ativo) return;
      const pedido = idDaUrl();
      if (pedido && s.web && !s.conta && !b.quadros.some(q => q.id === pedido)) pendente.current = pedido;
      // Com um link pendente, o endereço fica como está até a pessoa entrar.
      if (!pendente.current) selecionar(atual.current ?? pedido ?? b.quadros[0]?.id ?? null, true);
      if (entrou) retomar(b, s);
      sessionStorage.removeItem(SALVAR_DEPOIS);
    };
    void carregar().catch(e => { inicio = undefined; if (ativo) falha(e); }).finally(() => { if (ativo) iniciar(false); });
    const navegar = () => void trocar(idDaUrl());
    const ajustar = () => abrirLateral(!estreita.matches);
    window.addEventListener('popstate', navegar);
    estreita.addEventListener('change', ajustar);
    return () => {
      ativo = false;
      cancelar?.();
      window.removeEventListener('popstate', navegar);
      estreita.removeEventListener('change', ajustar);
    };
  }, [atualizar, trocar, selecionar, falha]);

  useEffect(() => {
    if (!sessao) return;
    const focar = () => { if (!document.hidden) void api.marcarAberto(idAtual).catch(falha); };
    focar();
    window.addEventListener('focus', focar);
    document.addEventListener('visibilitychange', focar);
    return () => {
      window.removeEventListener('focus', focar);
      document.removeEventListener('visibilitychange', focar);
    };
  }, [idAtual, sessao, falha]);

  useEffect(() => {
    if (!idAtual) { setQuadro(null); return; }
    let vivo = true;
    api.abrir(idAtual).then(q => {
      if (vivo) setQuadro(semOQueFoiCriado(q, pendentes.current.get(q.id)?.operacoes ?? []));
    }).catch(e => {
      if (vivo) { falha(e); selecionar(null, true); }
    });
    return () => { vivo = false; };
  }, [idAtual, reabrir, selecionar, falha]);

  const aoSalvar = useCallback((r: QuadroResumo) => {
    definir(b => ({ ...b, quadros: [r, ...b.quadros.filter(x => x.id !== r.id)] }));
  }, []);

  const criar = async (pasta?: Pasta, origem?: ArquivoAberto, tipo?: TipoQuadro, nome = 'Sem título') => {
    if (ocupado) return;
    ocupar(true);
    try {
      if (!await salvarAntes()) return;
      const arquivo = origem?.arquivo;
      const texto = !!arquivo && markdown(arquivo.name);
      if (arquivo && !texto && !/\.(fluxos|json)$/i.test(arquivo.name)) {
        throw Error('Abra um arquivo .fluxos.json ou um texto .md.');
      }
      if (texto && arquivo.size > limite) throw Error('Este texto passa de 4 MB. Divida em arquivos menores.');
      const entrada = !arquivo ? undefined : texto
        ? { interno: false, conteudo: { ...(await import('./markdown')).documentoDeMarkdown(await arquivo.text(), arquivo.name), tipo: 'doc', nodes: [], edges: [] } }
        : prepararImportacao(await lerArquivo(arquivo, limite), arquivo.name);
      const q = await api.criar(nome, pasta, entrada?.conteudo, tipo);
      if (!entrada && ITENS[tipo ?? 'fluxo'].comecarSozinho) comeco.current = q.id;
      // Um .md aberto vira documento novo; salvar por cima trocaria o texto do arquivo por JSON.
      if (origem?.acesso && !entrada?.interno && !texto) arquivos.set(q.id, vinculo(origem.acesso, origem.arquivo, q));
      aoSalvar(resumir(q));
      selecionar(q.id);
      avisar(entrada?.interno ? 'Arquivo interno aberto como cópia. Salve em outro arquivo para preservar o original.' : '');
    } catch (e) { falha(e); }
    finally { ocupar(false); }
  };

  const abrirArquivo = async () => {
    if (ocupado || !sessao) return;
    try {
      const origem = await escolherArquivo();
      if (!origem) seletorArquivo.current?.click();
      else await criar(undefined, origem);
    } catch (e) {
      if (!cancelou(e)) falha(Error('O arquivo não pôde ser aberto. Arraste o .fluxos.json ou o .md para esta janela.'));
    }
  };

  const aoAbrir = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'o' || e.altKey || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (e.repeat || document.querySelector('.em-construcao')) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    void abrirArquivo();
  });
  useEffect(() => {
    const teclas = (e: KeyboardEvent) => aoAbrir(e);
    window.addEventListener('keydown', teclas, true);
    return () => window.removeEventListener('keydown', teclas, true);
  }, []);

  /** Depois de entrar, abre a confirmação para salvar o rascunho que esperava. */
  function retomar(b: Biblioteca, s: Sessao) {
    const id = sessionStorage.getItem(SALVAR_DEPOIS);
    sessionStorage.removeItem(SALVAR_DEPOIS);
    const alvo = b.quadros.find(q => q.id === id && podeGuardar(q));
    if (alvo && guardar(s).destino) agir({ tipo: 'salvar', quadro: alvo });
  }

  const entrarGoogle = async (configurado = false) => {
    if (sessao?.web && !sessao.configurado) {
      avisar('O login Google ainda não está disponível neste endereço. Baixe o JSON para guardar seu fluxo.');
      return;
    }
    if (!configurado && !sessao?.configurado) { agir({ tipo: 'configurar' }); return; }
    ocupar(true);
    try {
      if (await salvarAntes()) location.assign((await api.entrar(pendente.current ? '#/' + pendente.current : location.hash)).url);
    } catch (e) { falha(e); }
    finally { ocupar(false); }
  };
  /** Na web abre a tela de entrada; no Mac o único login é o Google. */
  const entrar = (salvar?: string) => {
    if (salvar) sessionStorage.setItem(SALVAR_DEPOIS, salvar);
    else sessionStorage.removeItem(SALVAR_DEPOIS);
    if (sessao?.web) abrirEntrada('entrar');
    else void entrarGoogle();
  };
  const aoEntrar = async (s: Sessao) => {
    localStorage.removeItem(SEM_CONTA);
    usarSemConta(false);
    abrirEntrada(null);
    avisar('');
    autenticar(s);
    try {
      const b = await atualizar();
      const alvo = pendente.current;
      pendente.current = null;
      if (alvo && b.quadros.some(q => q.id === alvo)) selecionar(alvo, true);
      else if (!atual.current) selecionar(b.quadros[0]?.id ?? null, true);
      retomar(b, s);
    } catch (e) { falha(e); }
  };
  const pedir = (a: Acao) => {
    if (a.tipo === 'salvar' && sessao && !guardar(sessao).destino) entrar(a.quadro.id);
    else agir(a);
  };

  const concluir = async (q?: Quadro, removido?: string) => {
    agir(undefined);
    if (removido) arquivos.delete(removido);
    if (q) { aoSalvar(resumir(q)); selecionar(q.id); }
    try {
      const b = await atualizar();
      if (removido && removido === atual.current) {
        if (b.quadros.some(x => x.id === removido)) reabrirAtual();
        else selecionar(b.quadros[0]?.id ?? null, true);
      }
    } catch (e) { falha(e); }
  };

  const mensagem = desconectado ? 'Reconectando ao Rabiscaí…' : aviso || biblioteca.aviso;
  const resumo = biblioteca.quadros.find(q => q.id === idAtual);
  const modo = modoDa(sessao ?? { configurado: false, conta: null });
  const guardarAtual = (q: Quadro) => {
    const r = resumo ?? resumir(q);
    return podeGuardar(r) && sessao ? { botao: guardar(sessao, modo).botao, acao: () => pedir({ tipo: 'salvar', quadro: r }) } : undefined;
  };
  const telaEntrada = !!sessao?.web && (!!etapa || (!sessao.conta && !semConta));
  useEffect(() => {
    if (!sessao?.web) return;
    const caminho = telaEntrada ? '/login' : '/';
    if (location.pathname !== caminho) history.replaceState(null, '', caminho + location.hash);
  });
  return <><div className={'app' + (lateral ? '' : ' lateral-fechada')} inert={telaEntrada}
    onDragOverCapture={e => {
      if (!e.dataTransfer.types.includes('Files') || imagemNoDocumento(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      arrastar(true);
    }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) arrastar(false); }}
    onDropCapture={e => {
      if (!e.dataTransfer.types.includes('Files') || imagemNoDocumento(e)) return;
      e.preventDefault();
      e.stopPropagation();
      arrastar(false);
      const arquivos = e.dataTransfer.files;
      if (arquivos.length !== 1) { avisar('Abra um arquivo por vez.'); return; }
      if (document.querySelector('.em-construcao')) { avisar('Aguarde o desenho terminar para abrir outro arquivo.'); return; }
      const arquivo = arquivos[0];
      const item = e.dataTransfer.items[0] as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };
      const acesso = item?.getAsFileSystemHandle?.();
      void Promise.resolve(acesso).catch(() => null).then(handle => criar(undefined, {
        arquivo, acesso: handle?.kind === 'file' ? handle as FileSystemFileHandle : undefined,
      }));
    }}
    onKeyDown={e => {
    if (e.key === 'Escape' && estreita.matches && !acao && !contaWeb) abrirLateral(false);
  }}>
    <input ref={seletorArquivo} type="file" hidden accept=".json,.fluxos,.md,.markdown,application/json,text/markdown" aria-label="Arquivo do Rabiscaí ou texto Markdown"
      onChange={e => {
        const arquivo = e.target.files?.[0];
        e.target.value = '';
        if (arquivo) void criar(undefined, { arquivo });
      }}/>
    {arrastando && <div className="soltar-arquivo"><div><FileUp size={30}/><strong>Solte para abrir no Rabiscaí</strong><span>Arquivo .fluxos.json ou texto .md</span></div></div>}
    {lateral && <button className="fundo-lateral" aria-label="Voltar ao quadro" onClick={() => abrirLateral(false)}/>}
    <Lateral biblioteca={biblioteca} atual={idAtual} sessao={sessao ?? { configurado: false, conta: null }} modo={modo}
      aberta={lateral} contaWeb={gerenciar} ocupada={ocupado || iniciando || !sessao} entrar={() => entrar()}
      entrarGoogle={() => void entrarGoogle()} selecionar={trocar}
      criar={(pasta, tipo, nome) => void criar(pasta, undefined, tipo, nome)} abrirArquivo={abrirArquivo}
      fechar={() => abrirLateral(false)} agir={pedir} atualizar={() => void atualizar().catch(falha)}/>
    <main className="principal" inert={lateral && estreita.matches}>
      <button className="botao-icone alternar-lateral" title="Abrir biblioteca" aria-label="Abrir biblioteca" aria-controls="biblioteca"
        aria-expanded={lateral} onClick={() => abrirLateral(true)}><PanelLeftOpen size={19}/></button>
      {quadro && quadro.id === idAtual ? !ehDesenho(quadro) ? (
        <Suspense fallback={<div className="vazio" role="status"><LoaderCircle className="girar"/>Abrindo o documento…</div>}>
          <EditorDocumento key={quadro.id} ref={editor} arquivos={arquivos} guardar={guardarAtual(quadro)} quadro={quadro}
            resumo={resumo ?? resumir(quadro)} onSalvo={aoSalvar} pegarComeco={pegarComeco} aoErro={falha} recarregar={reabrirAtual}/>
        </Suspense>
      ) : (
        <ReactFlowProvider key={quadro.id}>
          <Editor ref={editor} arquivos={arquivos} iaLocal={!sessao?.web} guardar={guardarAtual(quadro)} quadro={quadro} resumo={resumo ?? resumir(quadro)} onSalvo={aoSalvar}
            pegarPendentes={pegarPendentes} pegarComeco={pegarComeco} aoErro={falha} recarregar={reabrirAtual}/>
        </ReactFlowProvider>
      ) : iniciando || idAtual ? <div className="vazio" role="status"><LoaderCircle className="girar"/>Abrindo…</div> :
        <div className="vazio">{sessao?.web ? <InicioWeb/> : <Workflow size={36}/>}<h1>Por onde começamos?</h1>
          <p>{sessao?.web ? 'Escolha o que criar ou arraste um arquivo .fluxos.json ou .md para cá.' :
            'Escolha o que criar ou abra um arquivo do computador.'}</p>
          {sessao ? <div className="tipos-inicio">{TIPO_IDS.map(t => {
            const { icone: Icone, nome, descricao } = ITENS[t];
            return <button key={t} disabled={ocupado} onClick={() => void criar(undefined, undefined, t)}>
              <Icone size={22}/><strong>{nome}</strong><small>{descricao}</small>
            </button>;
          })}</div> :
            <button className="botao-primario" onClick={() => location.reload()}>Tentar de novo</button>}
          {sessao && <button className="abrir-inicio" disabled={ocupado} onClick={() => void abrirArquivo()}>
            <FolderOpen size={17}/>Abrir do computador
          </button>}
          {sessao?.web && !sessao.conta &&
            <button className="entrar-inicio" disabled={ocupado} onClick={() => entrar()}><LogIn size={16}/>Fazer login</button>}
        </div>}
      {mensagem && <div className="aviso" role="status">{mensagem}
        {!desconectado && (aviso ? <button title="Dispensar" onClick={() => avisar('')}><X size={15}/></button> :
          <button onClick={() => void atualizar().catch(falha)}>Atualizar</button>)}
      </div>}
    </main>
    {sessao?.web && sessao.conta && contaWeb === 'mcp' && <ConectarMcp modo={modo} fechar={() => gerenciar(undefined)}/>}
    {acao && sessao && <Acoes acao={acao} biblioteca={biblioteca} sessao={sessao} modo={modo} fechar={() => agir(undefined)}
      salvarAntes={salvarAntes} entrar={() => void entrarGoogle(true)} concluir={concluir}/>}
  </div>
    {telaEntrada && sessao && <Entrada etapa={etapa ?? 'entrar'} token={token} google={sessao.configurado} aviso={aviso} aoEntrar={s => void aoEntrar(s)}
      entrarGoogle={() => void entrarGoogle()} privacidade={() => gerenciar('privacidade')}
      semConta={() => {
        localStorage.setItem(SEM_CONTA, '1');
        sessionStorage.removeItem(SALVAR_DEPOIS);
        pendente.current = null;
        usarSemConta(true);
        abrirEntrada(null);
        avisar('');
      }}/>}
    {sessao?.web && contaWeb === 'privacidade' && <Privacidade fechar={() => gerenciar(undefined)}/>}
  </>;
}

function InicioWeb() {
  return <svg className="inicio-web" viewBox="0 0 254 94" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
    <g style={{ stroke: 'var(--traco-desenho, #514569)' }}>
      <path fill="#dcd1ff" d="M20 28Q37 27 60 25C81 24 86 57 63 59L21 61C-1 61 0 31 20 28Z"/>
      <path d="M20 26 59 25M11 54Q17 62 41 59" opacity=".38"/>
      <path d="M80 42Q94 41 101 44l-6-6m6 6-8 4"/>
      <path fill="#ffedb7" d="M108 43 137 13 167 42 137 74Z"/>
      <path d="m108 45 29-30 29 28-26 29" opacity=".45"/>
      <path d="M174 43q11 0 18 2l-5-6m5 6-7 4"/>
      <path fill="#c2eedc" d="M205 29q19 1 36 0 7 0 7 7l-1 22q0 6-6 6l-36-1q-6 0-5-6l1-22q0-5 4-6Z"/>
      <path d="m215 46 6 6 12-14" stroke="#34765c" strokeWidth="2.5"/>
    </g>
    <path d="m241 18 5-7m-13 6 1-9m-95 74 2 5m-13-6-4 6" stroke="#8b77cc"/>
  </svg>;
}
