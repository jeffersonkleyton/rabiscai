import { useMemo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  useEdges,
  useInternalNode,
  useNodes,
  useReactFlow,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import { useEditor } from './contexto';
import { Editavel } from './Editavel';
import { corNaTela } from './paleta';
import { ehForma, type FormaNode, type No, type SetaEdge } from './tipos';

import type { Caixa } from './geometria';

const caixa = (n: InternalNode<FormaNode>): Caixa => ({
  x: n.internals.positionAbsolute.x,
  y: n.internals.positionAbsolute.y,
  w: n.measured.width ?? n.width ?? 0,
  h: n.measured.height ?? n.height ?? 0,
});

export function SetaAresta({ id, source, target, data, selected }: EdgeProps<SetaEdge>) {
  const origem = useInternalNode<FormaNode>(source);
  const destino = useInternalNode<FormaNode>(target);
  const { editandoId, setEditandoId, recentes, nascendo, modo } = useEditor();
  const nova = nascendo.has(id);
  const { updateEdgeData } = useReactFlow();
  const editando = editandoId === id;
  const nos = useNodes<No>();
  const temIda = useEdges<SetaEdge>().some((e) => e.source === target && e.target === source);

  const geometria = useMemo(() => {
    if (!origem || !destino) return null;
    const outras = nos
      .filter((n) => ehForma(n) && n.id !== source && n.id !== target)
      .map((n) => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? 0, h: n.measured?.height ?? n.height ?? 0 }));
    return modo.ligacao({
      a: caixa(origem), b: caixa(destino), outras, temIda, id,
      corDestino: destino.data.cor, selecionada: !!selected, tracejada: !!data?.tracejada,
    });
  }, [origem, destino, nos, source, target, temIda, modo, id, selected, data?.tracejada]);
  if (!geometria) return null;
  const tracejado = data?.tracejada ? '7 6' : undefined;

  return (
    <>
      <BaseEdge id={id} path={geometria.caminho} interactionWidth={26} style={{ stroke: 'transparent' }} />
      <g className={`seta-rabisco${recentes.has(id) ? ' chegou' : ''}${nova ? ' nascendo' : ''}`}>
        {geometria.linha.map((t, i) => (
          <path
            key={`l${i}`}
            d={t.d}
            stroke={t.stroke}
            style={{ stroke: corNaTela(t.stroke) }}
            strokeWidth={t.strokeWidth}
            strokeDasharray={nova ? undefined : tracejado}
            pathLength={nova ? 1 : undefined}
            fill="none"
            strokeLinecap="round"
          />
        ))}
        {geometria.ponta.map((t, i) => (
          <path key={`p${i}`} className="ponta" d={t.d} stroke={t.stroke} style={{ stroke: corNaTela(t.stroke) }} strokeWidth={t.strokeWidth} fill="none" strokeLinecap="round" />
        ))}
      </g>
      {(data?.texto || editando) && (
        <EdgeLabelRenderer>
          <div
            className={`seta-rotulo nodrag nopan${selected ? ' selecionada' : ''}${nova ? ' nascendo' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${geometria.rotuloX}px, ${geometria.rotuloY}px)` }}
            onDoubleClick={() => setEditandoId(id)}
          >
            {editando ? (
              <Editavel
                valor={data?.texto ?? ''}
                onConfirmar={(texto) => {
                  updateEdgeData(id, { texto });
                  setEditandoId(null);
                }}
              />
            ) : (
              data?.texto
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
