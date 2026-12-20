import { CLIENTE } from './eventos';
import type { Biblioteca, Pasta, Permanente, Quadro, QuadroResumo, Sessao as SessaoLocal, TipoQuadro } from './tipos';

/** Na web, `acesso` diz como esta sessão entrou. `googleNaConta` vale para uma conta com senha que também tem Google. */
export type Sessao = SessaoLocal & {
  web?: boolean; mcpExpira?: number; acesso?: 'senha' | 'google'; googleNaConta?: boolean;
};
type Senha = { email: string; senha: string };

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
  entrar: (retorno = location.hash) => pedir<{ url: string }>('google/entrar', 'POST', { retorno }),
  configurar: (json: unknown) => pedir('google/configurar', 'POST', json),
  sair: () => pedir('conta/sair', 'POST'),
  cadastrar: (dados: Senha & { nome: string }) => pedir<Sessao>('conta/cadastrar', 'POST', dados),
  entrarComSenha: (dados: Senha) => pedir<Sessao>('conta/entrar', 'POST', dados),
  esqueci: (email: string) => pedir('conta/esqueci', 'POST', { email }),
  redefinir: (token: string, senha: string) => pedir<Sessao>('conta/redefinir', 'POST', { token, senha }),
  /** O e-mail da conta do link, sem gastar o link. */
  contaDoLink: (token: string) => pedir<{ email: string }>('conta/link', 'POST', { token }),
  conectarMcp: () => pedir<{ token: string; expira: number }>('mcp', 'POST'),
  revogarMcp: () => pedir('mcp', 'DELETE'),
  listar: () => pedir<Biblioteca>('biblioteca'),
  abrir: (id: string) => pedir<Quadro>('quadros/' + id),
  criar: (nome: string, pasta?: Pasta, documento?: unknown, tipo?: TipoQuadro) => pedir<Quadro>('quadros', 'POST', {
    nome, tipo, abrir: false, pastaId: pasta?.id, temporario: documento !== undefined || pasta?.armazenamento === 'temporario', documento,
  }),
  salvar: (quadro: Quadro, aoSair = false) => pedir<QuadroResumo>('quadros/' + quadro.id, 'PUT', quadro, aoSair),
  /** Com destino, transforma um rascunho em item permanente; sem ele, só troca de pasta. */
  mover: (id: string, destino: Permanente | undefined, pastaId?: string) =>
    pedir<Quadro>('quadros/' + id + '/mover', 'POST', { destino, pastaId }),
  apagar: (id: string) => pedir('quadros/' + id, 'DELETE'),
  salvarPasta: (nome: string, pasta?: Pasta) =>
    pedir<Pasta | undefined>('pastas' + (pasta ? '/' + pasta.id : ''), pasta ? 'PUT' : 'POST', { nome }),
  excluirPasta: (id: string) => pedir('pastas/' + id, 'DELETE'),
  marcarAberto: (quadroId: string | null) => pedir('aberto', 'POST', { quadroId }),
  pedirIa: (quadroId: string, pedido: string) => pedir('ia', 'POST', { quadroId, pedido }),
};
