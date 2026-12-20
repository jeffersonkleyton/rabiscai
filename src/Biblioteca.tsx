import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown, ChevronRight, Cloud, Ellipsis, ExternalLink, Folder, FolderInput, FolderOpen,
  FolderPlus, History, LogIn, LogOut, PanelLeftClose, Pencil, Plus, RefreshCw,
  Search, Trash2, X, Plug, ShieldCheck,
} from 'lucide-react';
import type { Sessao } from './api';
import { EscolherTema, Menu } from './Controles';
import { Simbolo } from './Icones';
import { ITENS } from './itens';
import { guardar, LUGARES, mostrarVazio, ORDEM, podeGuardar, type Modo } from './lugares';
import { TIPO_IDS, type Armazenamento, type Biblioteca, type Pasta, type QuadroResumo, type TipoQuadro } from './tipos';

/** Opções de um menu de criação: ícone, nome e uma linha sobre cada tipo. */
const opcoesNovo = (criar: (tipo: TipoQuadro) => void, sufixo = '') => TIPO_IDS.map(t => {
  const { icone: Icone, nome, novo, descricao } = ITENS[t];
  return <button key={t} onClick={() => criar(t)}><Icone/>
    {sufixo ? novo + sufixo : <span>{nome}<small>{descricao}</small></span>}</button>;
});

export type Acao =
  | { tipo: 'pasta'; pasta?: Pasta }
  | { tipo: 'excluirPasta'; pasta: Pasta }
  | { tipo: 'apagar' | 'mover' | 'salvar'; quadro: QuadroResumo }
  | { tipo: 'configurar' | 'sair' };

type Props = {
  biblioteca: Biblioteca;
  sessao: Sessao;
  modo: Modo;
  atual: string | null;
  aberta: boolean;
  ocupada: boolean;
  /** Na web abre a tela de entrada; no Mac, o login do Google. */
  entrar: () => void;
  entrarGoogle: () => void;
  selecionar: (id: string) => void;
  criar: (pasta?: Pasta, tipo?: TipoQuadro, nome?: string) => void;
  abrirArquivo: () => void;
  fechar: () => void;
  agir: (acao: Acao) => void;
  atualizar: () => void;
  contaWeb: (opcao: 'privacidade' | 'mcp') => void;
};

const limpar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
const data = (iso: string) => {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? 'Hoje, ' + hora :
    d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};

export function Lateral({ biblioteca, sessao, modo, atual, aberta, ocupada, entrar, entrarGoogle, selecionar, criar, abrirArquivo, fechar, agir, atualizar, contaWeb }: Props) {
  const { quadros, pastas } = biblioteca;
  const { conta, pastaDrive } = sessao;
  const [busca, buscar] = useState('');
  const campo = useRef<HTMLInputElement>(null);
  const [recolhidas, recolher] = useState<Set<string>>(new Set());
  const pastaAtual = quadros.find(q => q.id === atual)?.pastaId;
  const filtro = limpar(busca.trim());
  useEffect(() => {
    if (pastaAtual) recolher(antes => { const novo = new Set(antes); novo.delete(pastaAtual); return novo; });
  }, [atual, pastaAtual]);
  useEffect(() => {
    const atalho = (e: KeyboardEvent) => {
      if (aberta && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        campo.current?.focus();
      }
    };
    document.addEventListener('keydown', atalho);
    return () => document.removeEventListener('keydown', atalho);
  }, [aberta]);

  function item(q: QuadroResumo) {
    const ativo = atual === q.id;
    const Icone = ITENS[q.tipo ?? 'fluxo'].icone;
    return <div key={q.id} className={'item-quadro' + (ativo ? ' ativo' : '')}>
      <button className="abrir-quadro" aria-current={ativo ? 'page' : undefined} onClick={() => { buscar(''); selecionar(q.id); }}>
        <Icone size={17} strokeWidth={1.75}/>
        <span className="item-info"><span title={q.nome}>{q.nome}</span><small>{data(q.atualizadoEm)}</small></span>
      </button>
      <Menu texto={'Opções de ' + q.nome} botao={<Ellipsis size={17}/>} classe="mais-acoes">
        {podeGuardar(q) && <button onClick={() => agir({ tipo: 'salvar', quadro: q })}><Cloud/>{guardar(sessao, modo).botao}</button>}
        {q.armazenamento !== 'local' && <button onClick={() => agir({ tipo: 'mover', quadro: q })}><FolderInput/>Mover para pasta</button>}
        <button className="perigo" onClick={() => agir({ tipo: 'apagar', quadro: q })}><Trash2/>{LUGARES[q.armazenamento ?? 'local'].apagar.menu}</button>
      </Menu>
    </div>;
  }

  function grupo(lugar: Armazenamento) {
    const { grupo: titulo, icone: Icone, vazio } = LUGARES[lugar];
    const lista = quadros.filter(q => q.armazenamento === lugar);
    const diretorios = pastas.filter(p => p.armazenamento === lugar);
    const visiveis = lista.filter(q => limpar(q.nome).includes(filtro));
    const raizes = visiveis.filter(q => !q.pastaId);
    if (!lista.length && !diretorios.length && !mostrarVazio(lugar, modo)) return null;
    const grupos = diretorios.map(p => {
      const filhos = (limpar(p.nome).includes(filtro) ? lista : visiveis).filter(q => q.pastaId === p.id);
      if (filtro && !filhos.length && !limpar(p.nome).includes(filtro)) return null;
      const expandida = !!filtro || !recolhidas.has(p.id);
      return <div key={p.id} className="pasta">
        <div className="pasta-linha">
          <button aria-expanded={expandida} onClick={() => {
            const novo = new Set(recolhidas);
            if (expandida) novo.add(p.id); else novo.delete(p.id);
            recolher(novo);
          }}>
            <ChevronRight className="setinha" size={13}/>
            {expandida ? <FolderOpen size={17}/> : <Folder size={17}/>}
            <span title={p.nome}>{p.nome}</span><small>{filhos.length}</small>
          </button>
          <Menu texto={'Opções da pasta ' + p.nome} botao={<Ellipsis size={16}/>} classe="mais-acoes">
            {opcoesNovo(t => { buscar(''); criar(p, t); }, ' aqui')}
            <button onClick={() => agir({ tipo: 'pasta', pasta: p })}><Pencil/>Renomear pasta</button>
            <button className="perigo" onClick={() => agir({ tipo: 'excluirPasta', pasta: p })}><Trash2/>Remover pasta</button>
          </Menu>
        </div>
        {expandida && <div className="filhos">{filhos.length ? filhos.map(item) :
          <Menu classe="pasta-vazia" texto={'Criar na pasta ' + p.nome} botao={<><Plus size={14}/>Criar aqui</>}>
            {opcoesNovo(t => criar(p, t))}
          </Menu>}</div>}
      </div>;
    }).filter(Boolean);
    if (filtro && !grupos.length && !raizes.length) return null;
    const entrarNoDrive = lugar === 'drive' && modo.drive === 'entrar';
    return <section key={lugar} className="grupo">
      <div className="grupo-topo"><Icone size={15}/><h2>{titulo}</h2>
        {lugar === modo.padrao &&
          <button className="botao-icone" title="Nova pasta" aria-label="Nova pasta" onClick={() => agir({ tipo: 'pasta' })}><FolderPlus size={16}/></button>}
      </div>
      {grupos}{raizes.map(item)}
      {entrarNoDrive ? <div className="entrar-drive"><span>Entre com o Google para ver seus arquivos.</span>
        <button className="google" onClick={entrarGoogle} disabled={ocupada}><img src="/google.svg" width="16" height="16" alt=""/>Entrar com Google</button>
      </div> : !grupos.length && !raizes.length && <span className="sem-itens">{vazio}</span>}
    </section>;
  }

  const grupos = ORDEM.map(grupo);

  return <aside id="biblioteca" className="lateral" aria-label="Biblioteca" inert={!aberta}>
    <div className="lateral-topo">
      <Simbolo/>
      <span className="marca">Rabiscaí</span>
      <EscolherTema/>
      <button className="botao-icone" title="Atualizar biblioteca" aria-label="Atualizar biblioteca" onClick={atualizar}><RefreshCw size={15}/></button>
      <button className="botao-icone recolher" aria-label="Fechar biblioteca" title="Fechar biblioteca" onClick={fechar}><PanelLeftClose size={18}/></button>
    </div>
    <div className="criar">
      <Menu classe="novo" texto="Criar" desabilitado={ocupada} botao={<><Plus size={18}/>Novo<ChevronDown size={15}/></>}>
        {opcoesNovo(t => { buscar(''); criar(undefined, t); })}
      </Menu>
      <button className="importar" title="Abrir do computador (⌘O / Ctrl+O)" aria-label="Abrir do computador" aria-keyshortcuts="Control+O Meta+O"
        onClick={() => { buscar(''); abrirArquivo(); }} disabled={ocupada}><FolderOpen size={17}/>Abrir</button>
    </div>
    <label className="busca"><Search size={16}/>
      <input ref={campo} type="text" aria-label="Buscar ou criar" placeholder="Buscar ou criar" value={busca}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); buscar(''); campo.current?.blur(); } }}
        onChange={e => buscar(e.target.value)}/>
      {busca ? <button aria-label="Limpar busca" onClick={() => buscar('')}><X size={15}/></button> : <kbd>⌘ K</kbd>}
    </label>
    <nav className="lista-quadros">
      {grupos.some(Boolean) ? grupos : <div className="busca-vazia"><Search size={22}/>Nada encontrado<button onClick={() => buscar('')}>Limpar busca</button></div>}
      {busca.trim() && <div className="criar-busca">
        <span>Criar "{busca.trim()}" como</span>
        <div>{TIPO_IDS.map(t => {
          const { icone: Icone, nome } = ITENS[t];
          return <button key={t} disabled={ocupada} onClick={() => { const titulo = busca.trim(); buscar(''); criar(undefined, t, titulo); }}><Icone size={14}/>{nome}</button>;
        })}</div>
      </div>}
    </nav>
    <footer className="conta">
      {!conta ? <>
        <div className="aviso-temporario"><History size={16}/><strong>Modo temporário</strong></div>
        {sessao.web ? <>
          <p>Rascunhos expiram após 12 horas sem uso. Entre para guardar o que você cria.</p>
          <button className="botao-primario fazer-login" onClick={entrar} disabled={ocupada}><LogIn size={17}/>Fazer login</button>
          <button className="privacidade" onClick={() => contaWeb('privacidade')}>Como usamos seus dados</button>
        </> : <>
          <p>Salve no computador ou entre para usar o Google Drive.</p>
          <button className="google" onClick={entrar} disabled={ocupada}><img src="/google.svg" width="17" height="17" alt=""/>Entrar com Google</button>
        </>}
      </> : <div className="perfil">
        <span className="avatar">{conta.nome.slice(0, 1).toUpperCase()}</span>
        <div className="item-info"><span>{conta.nome}</span><small title={conta.email}>{conta.email}</small></div>
        <Menu botao={<Ellipsis size={18}/>} texto="Gerenciar conta">
          {pastaDrive && <a href={pastaDrive} target="_blank" rel="noreferrer"><ExternalLink/>Abrir pasta no Drive</a>}
          {sessao.web && <>
            <button onClick={() => contaWeb('mcp')}><Plug/>Conectar MCP</button>
            <button onClick={() => contaWeb('privacidade')}><ShieldCheck/>Seus dados</button>
          </>}
          <button onClick={() => agir({ tipo: 'sair' })}><LogOut/>Sair da conta</button>
        </Menu>
      </div>}
    </footer>
  </aside>;
}
