import { useEffect, useState, type Ref } from 'react';
import { ArrowUp, LoaderCircle, Sparkles } from 'lucide-react';
import { api } from './api';
import { assinar } from './eventos';
import type { EstadoIa } from './eventosTipos';

type Props = { quadroId: string; salvarAntes: () => Promise<boolean>; construindo: boolean; ref?: Ref<HTMLInputElement> };

export function BarraIa({ quadroId, ref, salvarAntes, construindo }: Props) {
  const [pedido, setPedido] = useState('');
  const [estado, setEstado] = useState<EstadoIa | null>(null);
  const [texto, setTexto] = useState('');

  useEffect(
    () =>
      assinar((ev) => {
        if (ev.tipo !== 'ia' || ev.quadroId !== quadroId) return;
        setEstado(ev.estado);
        setTexto(ev.texto);
      }),
    [quadroId],
  );

  const ocupada = construindo || estado === 'pensando' || estado === 'trabalhando';

  const enviar = async () => {
    const p = pedido.trim();
    if (!p || ocupada) return;
    setEstado('pensando');
    setTexto('Pensando…');
    try {
      if (!await salvarAntes()) throw Error('Salve as alterações pendentes antes de pedir à IA.');
      await api.pedirIa(quadroId, p);
      setPedido('');
    } catch (e) {
      setEstado('erro');
      setTexto((e as Error).message);
    }
  };

  return (
    <div className="barra-ia">
      {estado && (
        <div role="status" className={`ia-balao ia-${estado}`}>
          {ocupada && <span className="ia-rabisco" />}
          <span>{texto}</span>
          {!ocupada && (
            <button className="ia-fechar" title="Fechar" onClick={() => setEstado(null)}>
              ×
            </button>
          )}
        </div>
      )}
      <form
        className="ia-campo"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        <span className="ia-marca"><Sparkles size={18} strokeWidth={1.8}/></span>
        <input
          ref={ref}
          value={pedido}
          onChange={(e) => setPedido(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
          aria-label="Pedido para a IA" placeholder="Peça à IA para criar ou editar um fluxo…"
          disabled={ocupada}
          spellCheck={false}
        />
        {!pedido && <kbd>/</kbd>}
        <button type="submit" title="Enviar pedido" aria-label="Enviar pedido" disabled={ocupada || !pedido.trim()}>
          {ocupada ? <LoaderCircle size={18} className="girar"/> : <ArrowUp size={20}/>}
        </button>
      </form>
    </div>
  );
}
