import { AlertCircle, LoaderCircle } from 'lucide-react';
import { LUGARES } from './lugares';
import type { Armazenamento } from './tipos';

/** Onde o item está salvo e se há algo a caminho, no cabeçalho de qualquer editor. */
export function Situacao({ erro, ocupado, salvando, armazenamento }: {
  erro: boolean; ocupado?: string | false; salvando: boolean; armazenamento?: Armazenamento;
}) {
  const { iconeSituacao: Icone, situacao } = LUGARES[armazenamento ?? 'local'];
  return <span className={'status' + (erro ? ' status-erro' : '')} role="status">
    {erro ? <><AlertCircle/>Não salvo</> : ocupado ? <><LoaderCircle className="girar"/>{ocupado}</> :
      salvando ? <><LoaderCircle className="girar"/>Salvando…</> : <><Icone/>{situacao}</>}
  </span>;
}
