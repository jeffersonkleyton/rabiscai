import { useEffect, useMemo, useRef, useState, type PointerEvent as EventoPonteiro } from 'react';
import { createReactBlockSpec, type ReactCustomBlockRenderProps } from '@blocknote/react';
import { Eraser, PenLine } from 'lucide-react';
import { RABISCO, lerRabisco } from '../blocos';
import { configRabisco, esquemaDocumento } from '../esquemaDocumento';
import { IconeDesfazer, IconeRefazer } from '../Icones';
import type { TracoData } from '../tipos';
import { BarraCaneta, usePincel } from './BarraCaneta';
import { CaminhoTraco, CaminhoVivo } from './TracoNo';
import { contorno, emOrdem, larguraDe, tocaTraco, tracoDoRabisco } from './traco';
import { useCaneta, type Ferramenta } from './useCaneta';

const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const lerSeguro = (json: string) => {
  const r = lerRabisco(json);
  return typeof r === 'string' ? [] : r;
};

function AreaRabisco({ block, editor }: ReactCustomBlockRenderProps<typeof configRabisco>) {
  const tracos = useMemo(() => lerSeguro(block.props.tracos), [block.props.tracos]);
  const [puxando, setPuxando] = useState<number | null>(null);
  const altura = puxando ?? block.props.altura;
  const [ferramenta, setFerramenta] = useState<Ferramenta>('caneta');
  const [pincel, mudarPincel] = usePincel();
  const [ocultos, setOcultos] = useState<ReadonlySet<number>>(new Set());
  const [cheio, setCheio] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const tela = useRef<SVGSVGElement>(null);
  const historia = useRef({ passado: [] as string[], futuro: [] as string[] });
  const apagados = useRef(new Set<number>());

  const mudar = (tracosNovos: string) => editor.updateBlock(block.id, { props: { tracos: tracosNovos } });
  const gravar = (novos: TracoData[]) => {
    const json = JSON.stringify(novos);
    if (json === block.props.tracos) return;
    historia.current.passado.push(block.props.tracos);
    historia.current.futuro = [];
    mudar(json);
  };
  const voltar = (de: 'passado' | 'futuro') => {
    const h = historia.current;
    const alvo = h[de].pop();
    if (alvo === undefined) return;
    h[de === 'passado' ? 'futuro' : 'passado'].push(block.props.tracos);
    mudar(alvo);
  };
  // Pixels de tela para o espaço de 720 do rabisco.
  const escala = () => RABISCO.largura / tela.current!.getBoundingClientRect().width;

  const caneta = useCaneta({
    ferramenta,
    ponto: (e) => {
      const r = tela.current!.getBoundingClientRect();
      const k = RABISCO.largura / r.width;
      return { x: limitar((e.clientX - r.left) * k, 0, RABISCO.largura), y: limitar((e.clientY - r.top) * k, 0, altura) };
    },
    aceita: (alvo) => !!alvo.closest('.tela-rabisco'),
    aoTracar: (pontos) => {
      const novo = tracoDoRabisco(pontos, pincel, 0.5 * escala());
      const total = tracos.reduce((n, t) => n + t.pontos.length, novo.pontos.length);
      if (tracos.length >= RABISCO.tracos || total > RABISCO.pontos) return setCheio(true);
      gravar([...tracos, novo]);
    },
    aoApagar: (a, b) => {
      const raio = 9 * escala();
      tracos.forEach((t, i) => {
        if (!apagados.current.has(i) && tocaTraco(t.pontos, a, b, raio + larguraDe(t) / 2)) apagados.current.add(i);
      });
      if (apagados.current.size !== ocultos.size) setOcultos(new Set(apagados.current));
    },
    aoFimApagar: () => {
      if (apagados.current.size) gravar(tracos.filter((_, i) => !apagados.current.has(i)));
      apagados.current = new Set();
      setOcultos(new Set());
    },
  });

  useEffect(() => {
    if (!cheio) return;
    const t = setTimeout(() => setCheio(false), 3200);
    return () => clearTimeout(t);
  }, [cheio]);

  // O ProseMirror do documento ouve o teclado e o mouse na raiz do editor. Dentro do rabisco, quem responde é o rabisco.
  const teclas = useRef((_: KeyboardEvent) => {});
  teclas.current = (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const tecla = e.key.toLowerCase();
    if (mod && (tecla === 'z' || tecla === 'y')) voltar(tecla === 'z' && !e.shiftKey ? 'passado' : 'futuro');
    else if (!mod && (tecla === 'p' || tecla === 'e')) setFerramenta(tecla === 'p' ? 'caneta' : 'borracha');
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const el = raiz.current!;
    const ouvir = (e: KeyboardEvent) => teclas.current(e);
    const parar = (e: Event) => e.stopPropagation();
    el.addEventListener('keydown', ouvir);
    el.addEventListener('mousedown', parar);
    return () => { el.removeEventListener('keydown', ouvir); el.removeEventListener('mousedown', parar); };
  }, []);

  const puxar = useRef<{ y: number; altura: number } | null>(null);
  const alca = {
    onPointerDown(e: EventoPonteiro<HTMLDivElement>) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      puxar.current = { y: e.clientY, altura: block.props.altura };
      setPuxando(block.props.altura);
    },
    onPointerMove(e: EventoPonteiro<HTMLDivElement>) {
      const p = puxar.current;
      if (p) setPuxando(Math.round(limitar(p.altura + (e.clientY - p.y) * escala(), RABISCO.altura.min, RABISCO.altura.max)));
    },
    onPointerUp() {
      if (!puxar.current) return;
      puxar.current = null;
      if (puxando !== null && puxando !== block.props.altura) editor.updateBlock(block.id, { props: { altura: puxando } });
      setPuxando(null);
    },
  };

  const desenhos = useMemo(() => emOrdem(tracos.map((traco, i) => ({ traco, i, d: contorno(traco.pontos, traco) }))), [tracos]);
  return <div ref={raiz} className={'rabisco-bloco com-' + ferramenta} tabIndex={0} aria-label="Rabisco"
    onPointerDownCapture={() => raiz.current?.focus({ preventScroll: true })}>
    <div className="barra-flutuante barra-rabisco">
      <button className={ferramenta === 'caneta' ? 'ativa' : ''} title="Caneta (P)" aria-label="Caneta" aria-pressed={ferramenta === 'caneta'}
        onClick={() => setFerramenta('caneta')}><PenLine size={17}/></button>
      <button className={ferramenta === 'borracha' ? 'ativa' : ''} title="Borracha (E)" aria-label="Borracha" aria-pressed={ferramenta === 'borracha'}
        onClick={() => setFerramenta('borracha')}><Eraser size={17}/></button>
      <span className="divisor"/>
      <BarraCaneta pincel={pincel} mudar={(p) => { mudarPincel(p); setFerramenta('caneta'); }}/>
      <span className="divisor"/>
      <button title="Desfazer no rabisco (⌘Z)" aria-label="Desfazer no rabisco" onClick={() => voltar('passado')}><IconeDesfazer/></button>
      <button title="Refazer no rabisco (⌘⇧Z)" aria-label="Refazer no rabisco" onClick={() => voltar('futuro')}><IconeRefazer/></button>
    </div>
    {cheio && <div className="aviso-rabisco" role="status">Este rabisco está cheio. Continue num rabisco novo.</div>}
    <svg ref={tela} className="tela-rabisco" viewBox={`0 0 ${RABISCO.largura} ${altura}`} {...caneta.eventos}>
      {desenhos.map(({ traco, i, d }) => !ocultos.has(i) && <CaminhoTraco key={i} d={d} pincel={traco}/>)}
      {ferramenta === 'caneta' && <CaminhoVivo vivo={caneta.vivo} pincel={pincel}/>}
    </svg>
    <div className="alca-rabisco" role="separator" aria-orientation="horizontal" aria-label="Altura do rabisco"
      aria-valuemin={RABISCO.altura.min} aria-valuemax={RABISCO.altura.max} aria-valuenow={altura} {...alca}/>
  </div>;
}

export const rabiscoBloco = createReactBlockSpec(configRabisco, { render: AreaRabisco });
export const esquemaEditor = esquemaDocumento.extend({ blockSpecs: { rabisco: rabiscoBloco() } });
