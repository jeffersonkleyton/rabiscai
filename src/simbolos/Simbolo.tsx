import { useEffect, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { carregarIcone, desenhoLocal } from './carregar';
import { nomeBasico } from './desenho';

export function Simbolo({ id, decorativo, tamanho = 24 }: { id: string; decorativo?: boolean; tamanho?: number }) {
  const [, atualizar] = useState(0);
  const [falhou, falhar] = useState('');
  const desenho = desenhoLocal(id);
  useEffect(() => {
    if (desenho) return;
    let ativo = true;
    const carregar = () => void carregarIcone(id).then(() => {
      if (ativo) atualizar(v => v + 1);
    }).catch(() => { if (ativo) falhar(id); });
    // Uma digitação rápida não deve disparar o download de cada resultado intermediário.
    const espera = decorativo ? window.setTimeout(carregar, 80) : undefined;
    if (!decorativo) carregar();
    window.addEventListener('online', carregar);
    return () => { ativo = false; clearTimeout(espera); window.removeEventListener('online', carregar); };
  }, [id, desenho, decorativo]);
  if (!desenho && falhou === id) return <CircleAlert aria-label="Falha ao carregar ícone" size={tamanho}/>;
  return <svg className="simbolo-fluxo" width={tamanho} height={tamanho} viewBox="0 0 24 24"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden={decorativo || undefined}
      role={decorativo ? undefined : 'img'} aria-label={decorativo ? undefined : nomeBasico(id)}
      data-icone={desenho ? id : undefined}>
    {desenho?.map(([d, largura, fundo], i) => <path key={i} d={d} pathLength="1"
      stroke={largura ? 'currentColor' : 'none'} strokeWidth={largura}
      fill={fundo ? 'currentColor' : 'none'} fillRule={fundo === 2 ? 'evenodd' : 'nonzero'}/>)}
  </svg>;
}
