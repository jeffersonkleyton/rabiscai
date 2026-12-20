import { geometriaGalho, geometriaSeta, type Caixa } from './geometria.ts';
import { tamanhoRaiz } from './operacoes.ts';
import { desenharGalho, desenharSeta, type Traco } from './rabisco.ts';
import { CORES, FORMAS, type CorId, type FormaId, type TipoDesenho } from './tipos.ts';

export type AcaoTecla = 'filho' | 'irmao' | 'editar' | 'apagarRamo';

type Ligacao = (l: {
  a: Caixa; b: Caixa; outras: Caixa[]; temIda: boolean;
  id: string; corDestino: CorId; selecionada: boolean; tracejada: boolean;
}) => { caminho: string; rotuloX: number; rotuloY: number; linha: Traco[]; ponta: Traco[] };

export type Modo = {
  ligacao: Ligacao;
  /** Organizar pergunta a direção. */
  direcoes: boolean;
  teclas: Partial<Record<string, AcaoTecla>>;
  /** O que o "+" ao redor da forma e uma seta solta no vazio criam; sem valor, um vizinho de fluxograma. */
  mais?: AcaoTecla;
  crescerComTexto: boolean;
  /** Primeira forma de um quadro vazio. */
  inicio: { forma: FormaId; cor?: CorId; texto: string; largura: number; altura: number };
  vazio: { titulo: string; comIa: string; semIa: string; botao: string; botaoComIa: boolean };
};

export const SELECIONADA = '#5b7fd6';
export const SETA = '#4b5262';

/** Comportamento de cada tipo de quadro de desenho. Documentos têm editor próprio. */
export const MODOS: Record<TipoDesenho, Modo> = {
  fluxo: {
    ligacao: ({ a, b, outras, temIda, id, selecionada, tracejada }) => {
      const g = geometriaSeta(a, b, outras, temIda);
      return { ...g, ...desenharSeta(g.caminho, g.ponta, id, selecionada ? SELECIONADA : SETA, tracejada) };
    },
    direcoes: true,
    teclas: {},
    crescerComTexto: false,
    inicio: { forma: 'pilula', texto: '', largura: FORMAS.pilula.largura, altura: FORMAS.pilula.altura },
    vazio: {
      titulo: 'O que vamos desenhar?',
      comIa: 'Peça à IA ou escolha uma forma ou um ícone para começar.',
      semIa: 'Escolha uma forma ou um ícone e puxe uma seta para ligar a próxima etapa.',
      botao: 'Adicionar início',
      botaoComIa: false,
    },
  },
  mapa: {
    ligacao: ({ a, b, id, corDestino, selecionada, tracejada }) => {
      const g = geometriaGalho(a, b);
      return { ...g, ...desenharGalho(g.caminho, id, selecionada ? SELECIONADA : CORES[corDestino].borda, tracejada) };
    },
    direcoes: false,
    teclas: { Tab: 'filho', Enter: 'irmao', F2: 'editar', Delete: 'apagarRamo', Backspace: 'apagarRamo' },
    mais: 'filho',
    crescerComTexto: true,
    inicio: { forma: 'pilula', cor: 'branco', texto: 'Tema central', ...tamanhoRaiz('Tema central') },
    vazio: {
      titulo: 'Qual é o tema central?',
      comIa: 'Peça um mapa mental à IA ou escreva o tema e abra os ramos com Tab.',
      semIa: 'Escreva o tema central. Tab cria um ramo e Enter cria outro ao lado.',
      botao: 'Escrever o tema central',
      botaoComIa: true,
    },
  },
};

export const modoDe = (tipo?: TipoDesenho) => MODOS[tipo ?? 'fluxo'];
