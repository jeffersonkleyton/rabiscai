import { useReactFlow, useViewport } from '@xyflow/react';
import { Maximize, Minus, Plus } from 'lucide-react';

export const moldura = () => innerWidth <= 700
  ? { top: '118px', left: '24px', right: '24px', bottom: '152px' } as const
  : { top: '90px', left: '88px', right: '48px', bottom: '116px' } as const;
export const reduzido = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Zoom() {
  const { zoomIn, zoomOut, fitView, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  const duration = reduzido() ? 0 : 240;
  return <div className="zoom ferramentas">
    <button title="Diminuir zoom" aria-label="Diminuir zoom" onClick={() => zoomOut({ duration })}><Minus size={15}/></button>
    <button className="porcentagem" title="Zoom de 100%" onClick={() => zoomTo(1, { duration })}>{Math.round(zoom * 100)}%</button>
    <button title="Aumentar zoom" aria-label="Aumentar zoom" onClick={() => zoomIn({ duration })}><Plus size={15}/></button>
    <span className="divisor"/>
    <button aria-label="Enquadrar fluxo" title="Enquadrar fluxo" onClick={() => fitView({ duration, maxZoom: 1.2, padding: moldura() })}><Maximize size={15}/></button>
  </div>;
}
