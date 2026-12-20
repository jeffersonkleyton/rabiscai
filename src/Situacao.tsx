import { AlertCircle, CloudCheck, HardDrive, LoaderCircle, Timer } from 'lucide-react';
import type { Armazenamento } from './tipos';

const LUGAR = {
  temporario: [Timer, 'Temporário'],
  drive: [CloudCheck, 'Salvo no Drive'],
  local: [HardDrive, 'Neste Mac'],
} as const;

/** Onde o item está salvo e se há algo a caminho, no cabeçalho de qualquer editor. */
export function Situacao({ erro, ocupado, salvando, armazenamento }: {
  erro: boolean; ocupado?: string | false; salvando: boolean; armazenamento?: Armazenamento;
}) {
  const [Icone, texto] = LUGAR[armazenamento ?? 'local'];
  return <span className={'status' + (erro ? ' status-erro' : '')} role="status">
    {erro ? <><AlertCircle/>Não salvo</> : ocupado ? <><LoaderCircle className="girar"/>{ocupado}</> :
      salvando ? <><LoaderCircle className="girar"/>Salvando…</> : <><Icone/>{texto}</>}
  </span>;
}
