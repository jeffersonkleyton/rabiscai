import { useCallback, useState } from 'react';
import { Highlighter } from 'lucide-react';
import { corNaTela } from '../paleta';
import { ESPESSURAS, ESPESSURA_IDS, TINTAS, TINTA_IDS, type Pincel } from '../tipos';

const CHAVE = 'rabiscai:pincel';
const PADRAO: Pincel = { cor: 'grafite', espessura: 'media' };

export const pincelDe = ({ cor, espessura, marca }: Pincel): Pincel => ({ cor, espessura, ...(marca && { marca }) });

function pincelSalvo(): Pincel {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE) ?? '');
    if (Object.hasOwn(TINTAS, p.cor) && Object.hasOwn(ESPESSURAS, p.espessura)) return pincelDe({ ...p, marca: p.marca === true || undefined });
  } catch { /* sem pincel guardado */ }
  return PADRAO;
}

/** A última cor, espessura e marca-texto valem no quadro e no documento, e voltam na próxima visita. */
export function usePincel() {
  const [pincel, setPincel] = useState(pincelSalvo);
  const mudar = useCallback((p: Pincel) => {
    setPincel(p);
    try { localStorage.setItem(CHAVE, JSON.stringify(p)); } catch { /* navegação privada */ }
  }, []);
  return [pincel, mudar] as const;
}

export function BarraCaneta({ pincel, mudar }: { pincel: Pincel; mudar: (p: Pincel) => void }) {
  return <div className="barra-caneta">
    {TINTA_IDS.map((cor) => (
      <button key={cor} className={'amostra' + (pincel.cor === cor ? ' ativa' : '')} title={TINTAS[cor].nome} aria-label={TINTAS[cor].nome}
        aria-pressed={pincel.cor === cor} style={{ background: corNaTela(TINTAS[cor].cor), borderColor: corNaTela(TINTAS[cor].cor) }}
        onClick={() => mudar({ ...pincel, cor })}/>
    ))}
    <span className="divisor"/>
    {ESPESSURA_IDS.map((espessura) => (
      <button key={espessura} className={'espessura' + (pincel.espessura === espessura ? ' ativa' : '')}
        title={'Traço ' + ESPESSURAS[espessura].nome.toLowerCase()} aria-label={'Traço ' + ESPESSURAS[espessura].nome.toLowerCase()}
        aria-pressed={pincel.espessura === espessura} onClick={() => mudar({ ...pincel, espessura })}>
        <span style={{ height: ESPESSURAS[espessura].largura * 0.8 + 1 }}/>
      </button>
    ))}
    <span className="divisor"/>
    <button className={'marca-texto' + (pincel.marca ? ' ativa' : '')} title="Marca-texto" aria-label="Marca-texto" aria-pressed={!!pincel.marca}
      onClick={() => mudar(pincelDe({ ...pincel, marca: pincel.marca ? undefined : true }))}>
      <Highlighter size={17}/>
    </button>
  </div>;
}
