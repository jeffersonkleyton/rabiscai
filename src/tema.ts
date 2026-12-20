import { useSyncExternalStore } from 'react';

// public/tema.js aplica a mesma regra antes da primeira pintura, com a mesma chave.
export const ESCOLHAS_TEMA = ['claro', 'escuro', 'auto'] as const;
export type EscolhaTema = (typeof ESCOLHAS_TEMA)[number];
/** Valor de data-theme no <html>. O CSS e o React Flow leem este atributo. */
export type Tema = 'light' | 'dark';
export const CHAVE_TEMA = 'rabiscai:tema';

export const temaDe = (escolha: EscolhaTema, sistemaEscuro: boolean): Tema =>
  escolha === 'escuro' || (escolha === 'auto' && sistemaEscuro) ? 'dark' : 'light';

const ehEscolha = (v: unknown): v is EscolhaTema => ESCOLHAS_TEMA.includes(v as EscolhaTema);

function escolhaSalva(): EscolhaTema {
  try {
    const v = localStorage.getItem(CHAVE_TEMA);
    return ehEscolha(v) ? v : 'auto';
  } catch { return 'auto'; }
}

type Estado = { escolha: EscolhaTema; tema: Tema };
const ouvintes = new Set<() => void>();
let sistema: MediaQueryList;
let estado: Estado;

function aplicar(escolha: EscolhaTema) {
  const tema = temaDe(escolha, sistema.matches);
  document.documentElement.dataset.theme = tema;
  if (estado?.escolha !== escolha || estado.tema !== tema) estado = { escolha, tema };
  ouvintes.forEach((avisar) => avisar());
}

/** Liga o automático ao sistema e acompanha a escolha feita em outra aba. Chamado uma vez, antes de desenhar. */
export function iniciarTema() {
  sistema = matchMedia('(prefers-color-scheme: dark)');
  const reaplicar = () => aplicar(escolhaSalva());
  sistema.addEventListener('change', reaplicar);
  addEventListener('storage', (e) => { if (e.key === CHAVE_TEMA) reaplicar(); });
  reaplicar();
}

export function escolherTema(escolha: EscolhaTema) {
  try { localStorage.setItem(CHAVE_TEMA, escolha); } catch { /* navegação privada: vale até fechar a aba */ }
  aplicar(escolha);
}

const assinar = (avisar: () => void) => {
  ouvintes.add(avisar);
  return () => void ouvintes.delete(avisar);
};

/** A escolha da pessoa e o tema que ela dá agora, que muda sozinho no automático. */
export const useTema = () => useSyncExternalStore(assinar, () => estado);
