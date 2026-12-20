import { useMemo } from 'react';
import { Handle, NodeResizer, Position, useReactFlow, type NodeProps } from '@xyflow/react';
import { useEditor } from './contexto';
import { Editavel } from './Editavel';
import { Simbolo } from './simbolos/Simbolo';
import { crescerParaTexto } from './operacoes';
import { desenharForma } from './rabisco';
import { CORES, LADOS, type FormaNode, type Lado } from './tipos';

const POSICAO: Record<Lado, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

export function FormaNo({ id, data, selected, width = 0, height = 0 }: NodeProps<FormaNode>) {
  const { editandoId, setEditandoId, criarVizinho, recentes, nascendo } = useEditor();
  const { updateNode } = useReactFlow<FormaNode>();
  const editando = editandoId === id;
  const tracos = useMemo(
    () => desenharForma(data.forma, width, height, data.cor, id),
    [data.forma, data.cor, width, height, id],
  );
  const soIcone = data.icone && !data.texto.trim() && !editando;
  const solto = data.forma === 'texto';
  const diametro = Math.min(width, height);
  const tamanho = soIcone ? diametro * (solto ? .87 : data.forma === 'losango' ? .43 : .6)
    : solto ? Math.max(16, Math.min(width * .72, height - 32, height * .56)) : Math.min(26, diametro * .42);
  const classes = ['forma', data.icone && 'com-icone', soIcone && 'so-icone', `forma-${data.forma}`, selected && 'selecionada', recentes.has(id) && 'chegou', nascendo.has(id) && 'nascendo']
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} style={{ color: CORES[data.cor].texto }} onDoubleClick={() => setEditandoId(id)}>
      <NodeResizer
        isVisible={selected && !editando}
        minWidth={data.icone && !soIcone ? 76 : 40}
        minHeight={data.icone ? (soIcone ? 40 : 58) : 28}
        keepAspectRatio={data.forma === 'circulo'}
        lineClassName="redim-linha"
        handleClassName="redim-ponto"
      />
      <svg className="rabisco" width={width} height={height}>
        {tracos.map((t, i) => (
          <path key={i} d={t.d} stroke={t.stroke} strokeWidth={t.strokeWidth} fill={t.fill ?? 'none'} pathLength={1} />
        ))}
      </svg>
      {data.icone && <Simbolo id={data.icone} tamanho={tamanho}/>}
      {editando ? (
        <Editavel
          className="rotulo-forma"
          valor={data.texto}
          onConfirmar={(texto) => {
            updateNode(id, n => {
              const { x, largura, altura } = n.data.icone ? crescerParaTexto(n, { texto }) : {};
              return { data: { ...n.data, texto }, ...(largura && {
                width: largura, height: altura, position: { ...n.position, x: x ?? n.position.x },
              }) };
            });
            setEditandoId(null);
          }}
        />
      ) : (
        !soIcone && <div className="rotulo-forma">{data.texto}</div>
      )}
      {LADOS.map((lado) => (
        <Handle key={lado} id={lado} type="source" position={POSICAO[lado]} className="ponto" />
      ))}
      {!editando &&
        LADOS.map((lado) => (
          <button
            key={lado}
            className={`mais mais-${lado} nodrag`}
            title="Criar próximo passo"
            onClick={(e) => {
              e.stopPropagation();
              criarVizinho(id, lado);
            }}
          >
            +
          </button>
        ))}
    </div>
  );
}
