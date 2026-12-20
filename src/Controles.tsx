import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Menu({ texto, botao, children, classe = '', desabilitado }: {
  texto: string; botao: ReactNode; children: ReactNode; classe?: string; desabilitado?: boolean;
}) {
  const [aberto, abrir] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const [acima, inverter] = useState(false);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: Event) => { if (!area.current?.contains(e.target as Node)) abrir(false); };
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { abrir(false); area.current?.querySelector('button')?.focus(); }
    };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('focusin', fora);
    document.addEventListener('keydown', fechar);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('focusin', fora);
      document.removeEventListener('keydown', fechar);
    };
  }, [aberto]);
  return <div ref={area} className={'menu ' + classe}>
    <button type="button" disabled={desabilitado} title={texto} aria-label={texto} aria-expanded={aberto}
      onClick={e => { inverter(e.currentTarget.getBoundingClientRect().bottom + 222 > innerHeight); abrir(!aberto); }}>
      {botao}
    </button>
    {aberto && <div className={'opcoes' + (acima ? ' acima' : '')} onClick={() => abrir(false)}>{children}</div>}
  </div>;
}

export function Dialogo({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    const campo = d.querySelector<HTMLInputElement>('input[type=text]');
    campo?.select();
    return () => d.close();
  }, []);
  return <dialog className="dialogo" ref={ref} aria-labelledby="titulo-dialogo" onCancel={fechar}
      onClick={e => { if (e.target === ref.current) fechar(); }}>
    <div>
      <header><h2 id="titulo-dialogo">{titulo}</h2>
        <button className="botao-icone" title="Fechar" aria-label="Fechar" onClick={fechar}><X size={17}/></button>
      </header>
      {children}
    </div>
  </dialog>;
}

export const erroDe = (erro: unknown) => erro instanceof Error ? erro.message : 'A operação não foi concluída.';

export async function lerArquivo(arquivo: File, limite = 4 * 1024 * 1024) {
  if (arquivo.size > limite) throw Error('O arquivo é grande demais para importar.');
  try { return JSON.parse(await arquivo.text()); }
  catch { throw Error('Escolha um arquivo JSON válido.'); }
}
