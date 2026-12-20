import type { Quadro, QuadroResumo } from './tipos.ts';

export type Conteudo = { serial: string; nome: string };
export type BaseSalva = Conteudo & { nomeNoDrive: string };

type Documento = Pick<Quadro, 'nodes' | 'edges' | 'blocos'>;

/** JSON com chaves em ordem, para comparar blocos que passaram pelo validador. */
export const canonico = (v: unknown): string => JSON.stringify(v, (_, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x);

// A ordem das propriedades muda ao passar pelo validador do servidor. Compare os campos do desenho,
// sem depender de campos de seleção/medição do React Flow nem da posição da câmera de cada tela.
export function desenho({ nodes, edges, blocos }: Documento) {
  if (blocos) return canonico(blocos);
  return JSON.stringify([
    nodes.map(n => n.type === 'traco'
      ? [n.id, n.position.x, n.position.y, n.width, n.height, 'traco', n.data.cor, n.data.espessura, !!n.data.marca, n.data.pontos]
      : [n.id, n.position.x, n.position.y, n.width, n.height, n.data.forma, n.data.cor, n.data.texto, n.data.icone]),
    edges.map(e => [e.id, e.source, e.target, e.sourceHandle, e.targetHandle, e.data?.texto, !!e.data?.tracejada]),
  ]);
}

type Transporte = {
  abrir: (id: string) => Promise<Quadro>;
  salvar: (q: Quadro, aoSair?: boolean) => Promise<QuadroResumo>;
};

export async function salvarComRevisao(api: Transporte, q: Quadro, base: BaseSalva, aoSair: boolean) {
  try {
    return await api.salvar(q, aoSair);
  } catch (erro) {
    // O Drive pode incrementar "version" ao indexar o arquivo, mesmo sem uma edição.
    // Só repita uma vez e ainda com a revisão exata devolvida pela releitura.
    if (aoSair || q.armazenamento !== 'drive' || (erro as { status?: number })?.status !== 409) throw erro;
    const remoto = await api.abrir(q.id);
    if (remoto.id !== q.id || remoto.armazenamento !== 'drive' || !remoto.versao ||
        remoto.versao === q.versao || remoto.nome !== base.nomeNoDrive ||
        desenho(remoto) !== desenho(JSON.parse(base.serial))) throw erro;
    return api.salvar({ ...q, versao: remoto.versao });
  }
}
