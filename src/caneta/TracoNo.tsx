import { useMemo } from 'react';
import { NodeResizer, type NodeProps } from '@xyflow/react';
import { corNaTela } from '../paleta';
import type { Pincel, TracoNode } from '../tipos';
import { OPACIDADE_MARCA, contorno, corDe, desnormalizarPontos } from './traco';
import { useTracoVivo, type Vivo } from './useCaneta';

/** Contorno de um traço já em coordenadas absolutas. Serve ao quadro, ao documento e à pré-visualização. */
export function CaminhoTraco({ d, pincel, alvo }: { d: string; pincel: Pincel; alvo?: boolean }) {
  return <>
    {alvo && <path className="alvo-traco" d={d} fill="none" stroke="transparent" strokeWidth={12} strokeLinejoin="round"/>}
    <path d={d} fill={corDe(pincel)} style={{ fill: corNaTela(corDe(pincel)) }} fillOpacity={pincel.marca ? OPACIDADE_MARCA : undefined}/>
  </>;
}

export function CaminhoVivo({ vivo, pincel }: { vivo: Vivo; pincel: Pincel }) {
  const pontos = useTracoVivo(vivo);
  return pontos && <CaminhoTraco d={contorno(pontos, pincel, false)} pincel={pincel}/>;
}

/** Sem alças de ligação: setas só ligam formas. Redimensionar estica o traço. */
export function TracoNo({ data, selected, width = 0, height = 0 }: NodeProps<TracoNode>) {
  const d = useMemo(() => contorno(desnormalizarPontos(data.pontos, width, height), data), [data, width, height]);
  return <div className={'traco' + (data.marca ? ' marca' : '')}>
    <NodeResizer isVisible={selected} minWidth={4} minHeight={4} lineClassName="redim-linha" handleClassName="redim-ponto"/>
    <svg width={width} height={height}><CaminhoTraco d={d} pincel={data} alvo/></svg>
  </div>;
}
