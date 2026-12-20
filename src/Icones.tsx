import type { ReactNode } from 'react';
import type { FormaId } from './tipos';

const DESENHOS: Record<FormaId, ReactNode> = {
  retangulo: <rect x="3" y="6" width="18" height="12" rx="2.5" />,
  pilula: <rect x="2" y="7" width="20" height="10" rx="5" />,
  losango: <path d="M12 3 21 12 12 21 3 12Z" />,
  circulo: <circle cx="12" cy="12" r="8" />,
  paralelogramo: <path d="M7 6h15l-5 12H2Z" />,
  nota: <path d="M4 4h16v11l-5 5H4Z M15 20v-5h5" />,
  texto: <path d="M5 6h14M12 6v13" />,
};

const traco = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export const IconeForma = ({ forma }: { forma: FormaId }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" {...traco}>
    {DESENHOS[forma]}
  </svg>
);

const icone = (desenho: ReactNode) => () => (
  <svg viewBox="0 0 24 24" width="18" height="18" {...traco}>
    {desenho}
  </svg>
);

/** O símbolo do Rabiscaí: uma caixa e um losango ligados por uma seta. */
export const Simbolo = ({ className = 'simbolo' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 34 34" fill="none" aria-hidden="true">
    <path d="M10 13v9q0 4 4 4h6m-4-4 4 4-4 4" stroke="#39364c" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/>
    <rect x="2.8" y="3.5" width="15" height="10.5" rx="3" fill="#c4afff" stroke="#4a3881" strokeWidth="1.7" transform="rotate(-5 10 9)"/>
    <path d="M25 16 33 24 25 32 17 24Z" fill="#a5e7c9" stroke="#24644b" strokeWidth="1.7" transform="rotate(5 25 24)"/>
  </svg>
);

export const IconeLixo = icone(<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />);
export const IconeDesfazer = icone(<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />);
export const IconeRefazer = icone(<path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />);
export const IconeBaixar = icone(<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />);
export const IconeMais = icone(<path d="M12 5v14M5 12h14" />);
export const IconeLateral = icone(<path d="M4 5h16v14H4ZM9 5v14" />);
export const IconeTracejado = icone(<path d="M3 12h3M10 12h4M18 12h3" />);
export const IconeInverter = icone(<path d="M4 8h14l-3-3M20 16H6l3 3" />);
export const IconeTexto = icone(<path d="M5 6h14M12 6v13" />);
