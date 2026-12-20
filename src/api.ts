import { CLIENTE } from './eventos';
import type { Biblioteca, Pasta, Quadro, QuadroResumo, Sessao as SessaoLocal, TipoQuadro } from './tipos';

export type Sessao = SessaoLocal & { web?: boolean; mcpExpira?: number };

async function pedir<T = void>(url: string, method = 'GET', dados?: unknown, aoSair = false): Promise<T> {
  const body = dados === undefined ? undefined : JSON.stringify(dados);
  const resposta = await fetch('/api/' + url, {
    method, body, keepalive: aoSair && !!body && new Blob([body]).size < 62000,
    headers: { 'content-type': 'application/json', 'x-origem': CLIENTE },
  }).catch(() => { throw Error('Sem conexão com o Rabiscaí. Confira se o aplicativo está rodando.'); });
  if (!resposta.ok) {
    const erro = await resposta.json().catch(() => null);
    throw Object.assign(Error(erro?.erro || 'O Rabiscaí não conseguiu concluir a operação.'), { status: resposta.status });
  }
  if (resposta.status === 204 || resposta.status === 202) return undefined as T;
  return resposta.json();
}

export const api = {
  sessao: () => pedir<Sessao>('sessao'),
  entrar: () => pedir<{ url: string }>('google/entrar', 'POST', { retorno: location.hash }),
  configurar: (json: unknown) => pedir('google/configurar', 'POST', json),
  sair: () => pedir('google/sair', 'POST'),
  conectarMcp: () => pedir<{ token: string; expira: number }>('mcp', 'POST'),
  revogarMcp: () => pedir('mcp', 'DELETE'),
  listar: () => pedir<Biblioteca>('biblioteca'),
  abrir: (id: string) => pedir<Quadro>('quadros/' + id),
  criar: (nome: string, pasta?: Pasta, documento?: unknown, tipo?: TipoQuadro) => pedir<Quadro>('quadros', 'POST', {
    nome, tipo, abrir: false, pastaId: pasta?.id, temporario: documento !== undefined || pasta?.armazenamento === 'temporario', documento,
  }),
  salvar: (quadro: Quadro, aoSair = false) => pedir<QuadroResumo>('quadros/' + quadro.id, 'PUT', quadro, aoSair),
  /** Com destino, transforma um rascunho em item permanente; sem ele, só troca de pasta. */
  mover: (id: string, destino: 'drive' | undefined, pastaId?: string) =>
    pedir<Quadro>('quadros/' + id + '/mover', 'POST', { destino, pastaId }),
  apagar: (id: string) => pedir('quadros/' + id, 'DELETE'),
  salvarPasta: (nome: string, pasta?: Pasta) =>
    pedir<Pasta | undefined>('pastas' + (pasta ? '/' + pasta.id : ''), pasta ? 'PUT' : 'POST', { nome }),
  excluirPasta: (id: string) => pedir('pastas/' + id, 'DELETE'),
  marcarAberto: (quadroId: string | null) => pedir('aberto', 'POST', { quadroId }),
  pedirIa: (quadroId: string, pedido: string) => pedir('ia', 'POST', { quadroId, pedido }),
};
