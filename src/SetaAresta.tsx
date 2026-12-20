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
import { desenharSeta } from './rabisco';
import type { FormaNode, SetaEdge } from './tipos';

import { geometriaSeta, type Caixa } from './geometria';

const caixa = (n: InternalNode<FormaNode>): Caixa => ({
  x: n.internals.positionAbsolute.x,
  y: n.internals.positionAbsolute.y,
  w: n.measured.width ?? n.width ?? 0,
  h: n.measured.height ?? n.height ?? 0,
});

export function SetaAresta({ id, source, target, data, selected }: EdgeProps<SetaEdge>) {
  const origem = useInternalNode<FormaNode>(source);
  const destino = useInternalNode<FormaNode>(target);
  const { editandoId, setEditandoId, recentes, nascendo } = useEditor();
  const nova = nascendo.has(id);
  const { updateEdgeData } = useReactFlow();
  const editando = editandoId === id;
  const nos = useNodes<FormaNode>();
  const temIda = useEdges<SetaEdge>().some((e) => e.source === target && e.target === source);

  const geometria = useMemo(() => {
    if (!origem || !destino) return null;
    const a = caixa(origem);
    const b = caixa(destino);
    const outras = nos
      .filter((n) => n.id !== source && n.id !== target)
      .map((n) => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? 0, h: n.measured?.height ?? n.height ?? 0 }));
    return geometriaSeta(a, b, outras, temIda);
  }, [origem, destino, nos, source, target, temIda]);

  const cor = selected ? '#5b7fd6' : '#4b5262';
  const tracos = useMemo(
    () => (geometria ? desenharSeta(geometria.caminho, geometria.ponta, id, cor, !!data?.tracejada) : null),
    [geometria, id, cor, data?.tracejada],
  );
  if (!geometria || !tracos) return null;
  const tracejado = data?.tracejada ? '7 6' : undefined;

  return (
    <>
      <BaseEdge id={id} path={geometria.caminho} interactionWidth={26} style={{ stroke: 'transparent' }} />
      <g className={`seta-rabisco${recentes.has(id) ? ' chegou' : ''}${nova ? ' nascendo' : ''}`}>
        {tracos.linha.map((t, i) => (
          <path
            key={`l${i}`}
            d={t.d}
            stroke={t.stroke}
            strokeWidth={t.strokeWidth}
            strokeDasharray={nova ? undefined : tracejado}
            pathLength={nova ? 1 : undefined}
            fill="none"
            strokeLinecap="round"
          />
        ))}
        {tracos.ponta.map((t, i) => (
          <path key={`p${i}`} className="ponta" d={t.d} stroke={t.stroke} strokeWidth={t.strokeWidth} fill="none" strokeLinecap="round" />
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
