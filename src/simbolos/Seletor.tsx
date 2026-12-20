import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, CornerDownLeft, Eraser, LoaderCircle, Search, SearchX, X } from 'lucide-react';
import { Simbolo } from './Simbolo';
import { total } from './lotes';
import { colecaoDe, nomeBasico } from './desenho';

const COLUNAS = 6;
const LINHA = 48;
const CHAVE = 'fluxos.icones.recentes';
export const TIPO_ICONE = 'application/x-fluxos-icone';
type Catalogo = typeof import('./busca');
type Item = { id: string; nome: string; colecao: string };

function recentes(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE) || '[]');
    return Array.isArray(l) ? l.slice(0, COLUNAS) : [];
  } catch { return []; }
}

export function lembrarIcone(id: string) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify([id, ...recentes().filter(k => k !== id)].slice(0, COLUNAS)));
  } catch { /* O editor também funciona sem armazenamento do navegador. */ }
}

type Props = {
  naForma: boolean;
  direita: boolean;
  selecionados: number;
  atual?: string;
  remover?: () => void;
  escolher: (id: string, naForma: boolean) => void;
  fechar: (focar?: boolean) => void;
};

export function Seletor({ naForma, direita, selecionados, atual, remover, escolher, fechar }: Props) {
  const [catalogo, definir] = useState<Catalogo>();
  const [erro, falha] = useState(false);
  const [tentativa, tentar] = useState(0);
  const [termo, digitar] = useState('');
  const [categoria, filtrar] = useState('');
  const [colecao, fonte] = useState('');
  const [aplicar, alterar] = useState(naForma);
  const [destaque, destacar] = useState<Item>();
  const [inicio, rolar] = useState(0);
  const painel = useRef<HTMLElement>(null);
  const busca = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const usandoSelecao = aplicar && !!selecionados;
  const semFiltro = !termo.trim() && !categoria && !colecao;

  useEffect(() => {
    let ativo = true;
    falha(false);
    import('./busca').then(mod => { if (ativo) definir(mod); }).catch(() => { if (ativo) falha(true); });
    return () => { ativo = false; };
  }, [tentativa]);
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) busca.current?.focus({ preventScroll: true });
    const fora = (e: Event) => {
      const alvo = e.target as Element;
      if (!painel.current?.contains(alvo) && !alvo.closest('[data-seletor]')) fechar();
    };
    const sair = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); }
    };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('focusin', fora);
    document.addEventListener('keydown', sair, true);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('focusin', fora);
      document.removeEventListener('keydown', sair, true);
    };
  }, [fechar]);
  useEffect(() => {
    const janela = window.visualViewport;
    if (!janela || !matchMedia('(max-width: 700px)').matches) return;
    const ajustar = () => {
      painel.current?.style.setProperty('--teclado', Math.max(0, innerHeight - janela.height - janela.offsetTop) + 'px');
    };
    ajustar();
    janela.addEventListener('resize', ajustar);
    janela.addEventListener('scroll', ajustar);
    return () => { janela.removeEventListener('resize', ajustar); janela.removeEventListener('scroll', ajustar); };
  }, []);
  const listaFiltrada = useMemo(() => catalogo?.buscarIcones(termo, categoria, colecao) ?? [],
    [catalogo, termo, categoria, colecao]);
  const ultimos = useMemo(() => {
    if (!semFiltro || !catalogo) return [];
    return recentes().map(id => listaFiltrada.find(item => item.id === id)).filter((i): i is NonNullable<typeof i> => !!i);
  }, [semFiltro, catalogo, listaFiltrada]);
  useLayoutEffect(() => {
    if (lista.current) lista.current.scrollTop = 0;
    rolar(0);
    destacar(undefined);
  }, [listaFiltrada]);

  function focar(i: number) {
    const el = lista.current;
    if (!el || !listaFiltrada.length) return;
    const alvo = Math.min(listaFiltrada.length - 1, Math.max(0, i));
    const y = Math.floor(alvo / COLUNAS) * LINHA;
    if (y < el.scrollTop) el.scrollTop = y;
    if (y + LINHA > el.scrollTop + el.clientHeight) el.scrollTop = y + LINHA - el.clientHeight;
    rolar(Math.floor(el.scrollTop / LINHA));
    destacar(listaFiltrada[alvo]);
    const seletor = '[data-indice="' + alvo + '"]';
    const visivel = el.querySelector<HTMLButtonElement>(seletor);
    if (visivel) visivel.focus({ preventScroll: true });
    else requestAnimationFrame(() => el.querySelector<HTMLButtonElement>(seletor)?.focus({ preventScroll: true }));
  }
  function teclas(e: KeyboardEvent, i: number) {
    const proximo: Record<string, number> = {
      ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - COLUNAS, ArrowDown: i + COLUNAS,
      Home: 0, End: listaFiltrada.length - 1,
    };
    if (!Object.hasOwn(proximo, e.key)) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i < COLUNAS) busca.current?.focus();
    else focar(proximo[e.key]);
  }
  function botao(item: Item, i?: number) {
    const { id, nome, colecao } = item;
    return <button key={id} type="button" data-indice={i} data-simbolo={id}
      title={nome + ' · ' + colecao} aria-label={nome + ' · ' + colecao}
      aria-pressed={usandoSelecao && atual === id} draggable
      tabIndex={i === undefined || i === inicio * COLUNAS ? 0 : -1}
      className={destaque?.id === id ? 'destacado' : ''}
      onPointerEnter={e => { if (e.pointerType === 'mouse') destacar(item); }}
      onFocus={() => destacar(item)}
      onKeyDown={e => { if (i !== undefined) teclas(e, i); }}
      onDragStart={e => { e.dataTransfer.setData(TIPO_ICONE, id); e.dataTransfer.effectAllowed = 'copy'; }}
      onClick={() => escolher(id, usandoSelecao)}>
      <Simbolo id={id} tamanho={23} decorativo/>
    </button>;
  }

  const primeira = Math.max(0, inicio - 1);
  const previa = destaque ?? (termo.trim() ? listaFiltrada[0] : undefined);
  const atualNome = useMemo(() => usandoSelecao && atual ? catalogo?.buscarIcones(atual).find(i => i.id === atual)?.nome : undefined, [usandoSelecao, atual, catalogo]);
  return <aside className={'seletor-icones' + (direita ? ' a-direita' : '')}
    ref={painel} aria-label="Biblioteca de ícones" id="seletor-icones"
    onDragOver={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
    <header>
      <h2>Ícones</h2>
      <span aria-live="polite">{(catalogo ? listaFiltrada.length : total).toLocaleString('pt-BR')}</span>
      <button className="botao-icone" title="Fechar (Esc)" aria-label="Fechar ícones" onClick={() => fechar(true)}><X size={18}/></button>
    </header>
    {selecionados > 0 && <div className="destino-icone">
      <button aria-pressed={!usandoSelecao} onClick={() => alterar(false)}>Ícone solto</button>
      <button aria-pressed={usandoSelecao} onClick={() => alterar(true)}>
        {selecionados > 1 ? 'Nas ' + selecionados + ' formas' : 'Na forma'}
      </button>
    </div>}
    <div className="campo-icone">
      <Search size={17}/>
      <input ref={busca} aria-label="Buscar ícones" value={termo} maxLength={100}
        autoComplete="off" spellCheck={false} placeholder="Pessoas, swarm, computadores…"
        onChange={e => digitar(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && listaFiltrada[0]) { e.preventDefault(); escolher(listaFiltrada[0].id, usandoSelecao); }
          if (e.key === 'ArrowDown') { e.preventDefault(); focar(0); }
        }}/>
      {termo && <button aria-label="Limpar busca" onClick={() => { digitar(''); busca.current?.focus(); }}><X size={15}/></button>}
    </div>
    <div className="filtros-icone">
      <label><select aria-label="Categoria de ícones" value={categoria} onChange={e => filtrar(e.target.value)}>
        <option value="">Todas as categorias</option>
        {Object.keys(catalogo?.categorias ?? {}).map(c => <option key={c}>{c}</option>)}
      </select><ChevronDown size={14}/></label>
      <label><select aria-label="Coleção de ícones" value={colecao} onChange={e => fonte(e.target.value)}>
        <option value="">Coleções</option>
        {catalogo?.colecoes.map(c => <option key={c}>{c}</option>)}
      </select><ChevronDown size={14}/></label>
    </div>
    {ultimos.length > 0 && <section className="ultimos-icones"><h3>Recentes</h3>
      <div className="grade-icones">{ultimos.map(i => botao(i))}</div></section>}
    {catalogo && listaFiltrada.length ? <div className="rolagem-icones" ref={lista}
      onScroll={e => rolar(Math.floor(e.currentTarget.scrollTop / LINHA))}
      onPointerLeave={() => destacar(undefined)}>
      <div style={{ height: Math.ceil(listaFiltrada.length / COLUNAS) * LINHA }}>
        <div className="grade-icones" style={{ transform: 'translateY(' + primeira * LINHA + 'px)' }}>
          {listaFiltrada.slice(primeira * COLUNAS, (inicio + 10) * COLUNAS)
            .map((item, i) => botao(item, primeira * COLUNAS + i))}
        </div>
      </div>
    </div> : <div className="icones-vazios" role="status">
      {erro ? <>Falha ao carregar os ícones.<button onClick={() => tentar(t => t + 1)}>Tentar de novo</button></> :
        !catalogo ? <><LoaderCircle size={20} className="girar"/>Carregando ícones…</> :
          <><SearchX size={26}/>Nenhum ícone encontrado
            <button onClick={() => { digitar(''); filtrar(''); fonte(''); busca.current?.focus(); }}>Limpar filtros</button></>}
    </div>}
    <footer>
      {previa ? <><Simbolo id={previa.id} tamanho={26} decorativo/>
        <div><strong>{previa.nome}</strong><small>{previa.colecao}</small></div>
        {previa === listaFiltrada[0] && termo && <CornerDownLeft size={15}/>}</> :
        usandoSelecao && atual ? <><Simbolo id={atual} decorativo/><div><strong>{atualNome ?? nomeBasico(atual)}</strong><small>{colecaoDe(atual)}</small></div></> :
          <div className="ajuda-icone">{usandoSelecao ? 'Escolha um ícone para a seleção.' : 'Clique ou arraste para o quadro.'}</div>}
      {usandoSelecao && remover && <button title="Remover ícone" aria-label="Remover ícone" onClick={remover}><Eraser size={15}/>Remover</button>}
    </footer>
  </aside>;
}
