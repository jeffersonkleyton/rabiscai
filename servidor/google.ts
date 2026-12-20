import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Conta } from '../src/tipos.ts';
import { Falha } from './dados.ts';

const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const PERFIL = 'https://openidconnect.googleapis.com/v1/userinfo';
const ESCOPO = 'https://www.googleapis.com/auth/drive.file';
const PASTA = path.join(homedir(), '.config', 'fluxos');
const ARQUIVO = path.join(PASTA, 'google.json');
type Cliente = { client_id: string; client_secret: string; desktop: boolean };
type Tokens = { access_token: string; refresh_token?: string; expires_in: number; scope: string };

export type Autorizacao = {
  estado: string; verificador: string; expira: number; retorno: string; redirecionamento: string; url: string;
};

function extrair(json: unknown): Cliente {
  const dados = json as { installed?: Cliente; web?: Cliente };
  const c = dados?.installed ?? dados?.web;
  if (!c || typeof c.client_id !== 'string' || !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(c.client_id)
      || typeof c.client_secret !== 'string' || !c.client_secret.trim() || c.client_secret.length > 512) {
    throw new Falha(400, 'Selecione o JSON de um cliente OAuth do Google para computador ou web.');
  }
  return { client_id: c.client_id, client_secret: c.client_secret, desktop: !!dados.installed };
}

export async function cliente(): Promise<Cliente | null> {
  const { FLUXOS_GOOGLE_CLIENT_ID: client_id, FLUXOS_GOOGLE_CLIENT_SECRET: client_secret } = process.env;
  if (client_id && client_secret) return extrair({ web: { client_id, client_secret } });
  try {
    return extrair(JSON.parse(await readFile(process.env.FLUXOS_GOOGLE_CREDENTIALS || ARQUIVO, 'utf8')));
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Falha(500, 'Confira o arquivo de configuração do Google no servidor do Fluxos.');
  }
}

export async function configurar(json: unknown) {
  if (process.env.FLUXOS_GOOGLE_CREDENTIALS || await cliente()) {
    throw new Falha(409, 'O cliente do Google já está configurado no servidor.');
  }
  const { client_id, client_secret, desktop } = extrair(json);
  await mkdir(PASTA, { recursive: true, mode: 0o700 });
  await writeFile(ARQUIVO, JSON.stringify({ [desktop ? 'installed' : 'web']: { client_id, client_secret } }),
    { flag: 'wx', mode: 0o600 });
}

async function exigirCliente() {
  const c = await cliente();
  if (!c) throw new Falha(409, 'Configure o cliente do Google antes de entrar.');
  return c;
}

export async function autorizar(origem: string, retorno: string): Promise<Autorizacao> {
  const c = await exigirCliente();
  const estado = randomBytes(32).toString('base64url');
  const verificador = randomBytes(48).toString('base64url');
  // Clientes de computador autorizam a raiz de loopback em uma porta local.
  const redirecionamento = origem + (c.desktop ? '/' : '/api/google/retorno');
  const params = new URLSearchParams({
    client_id: c.client_id, redirect_uri: redirecionamento, response_type: 'code',
    state: estado, scope: 'openid email profile ' + ESCOPO, access_type: 'offline',
    prompt: 'select_account consent', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verificador).digest('base64url'),
  });
  return { estado, verificador, expira: Date.now() + 600000, retorno, redirecionamento, url: GOOGLE + '?' + params };
}

const entrarNovamente = () => new Falha(401, 'A sessão do Google expirou. Entre de novo para salvar no Drive.');

async function token(campos: Record<string, string>): Promise<Tokens> {
  const { client_id, client_secret } = await exigirCliente();
  const res = await fetch(TOKEN, {
    method: 'POST', body: new URLSearchParams({ client_id, client_secret, ...campos }),
    signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (!res.ok) throw entrarNovamente();
  const t: Tokens = await res.json();
  if (!t.access_token || !Number.isFinite(t.expires_in)) throw entrarNovamente();
  return t;
}

// Tokens de usuário existem somente no processo e nunca vão para o navegador nem para o MCP.
export class Google {
  conta: Conta;
  private tokens: Tokens;
  private validade: number;
  private renovando?: Promise<void>;
  private encerrada = false;

  private constructor(t: Tokens, conta: Conta) {
    this.tokens = t;
    this.conta = conta;
    this.validade = Date.now() + t.expires_in * 1000;
  }

  static async entrar(a: Autorizacao, code: string) {
    const t = await token({ grant_type: 'authorization_code', code,
      redirect_uri: a.redirecionamento, code_verifier: a.verificador });
    if (!t.scope?.split(' ').includes(ESCOPO)) throw new Falha(403, 'Autorize o Fluxos a criar arquivos no Drive.');
    const res = await fetch(PERFIL, { headers: { Authorization: 'Bearer ' + t.access_token },
      signal: AbortSignal.timeout(12000), redirect: 'error' });
    if (!res.ok) throw entrarNovamente();
    const p = await res.json();
    if (!p.sub || !p.email || !p.email_verified) throw entrarNovamente();
    return new Google(t, { nome: String(p.name || p.email), email: String(p.email) });
  }

  sair() {
    this.encerrada = true;
    this.tokens = { access_token: '', expires_in: 0, scope: '' };
  }

  private async renovar() {
    const antiga = this.tokens.refresh_token;
    if (!antiga || this.encerrada) throw entrarNovamente();
    const t = await token({ grant_type: 'refresh_token', refresh_token: antiga });
    if (this.encerrada) throw entrarNovamente();
    this.tokens = { ...t, refresh_token: t.refresh_token || antiga };
    this.validade = Date.now() + t.expires_in * 1000;
  }

  async pedir(caminho: string, init: RequestInit = {}, novaTentativa = true): Promise<Response> {
    if (this.encerrada) throw entrarNovamente();
    if (this.validade < Date.now() + 60000) {
      this.renovando ??= this.renovar().finally(() => { this.renovando = undefined; });
      await this.renovando;
    }
    const headers = new Headers(init.headers);
    headers.set('Authorization', 'Bearer ' + this.tokens.access_token);
    const res = await fetch('https://www.googleapis.com' + caminho, {
      ...init, headers, signal: AbortSignal.timeout(20000), redirect: 'error',
    });
    if (res.status === 401 && novaTentativa) {
      this.validade = 0;
      return this.pedir(caminho, init, false);
    }
    if (res.status === 401) throw entrarNovamente();
    if (res.status === 412) throw new Falha(409, 'O arquivo mudou no Drive. Baixe sua versão antes de reabrir o quadro.');
    if (res.status === 404) throw new Falha(404, 'Este arquivo não está mais na pasta do Fluxos.');
    if (res.status === 403) throw new Falha(403, 'Confira o acesso ao Drive e se a API está ativada no projeto Fluxos.');
    if (!res.ok) throw new Falha(502, 'O Google Drive não confirmou a operação. Tente novamente.');
    return res;
  }
}
