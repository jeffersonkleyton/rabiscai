import { Falha } from '../../servidor/dados.ts'
import { aleatorio, digest, ORIGEM } from './seguranca.mjs'

const DRIVE = 'https://www.googleapis.com/auth/drive.file'
const RETORNO = ORIGEM + '/api/google/retorno'
const expirou = () => new Falha(401, 'O acesso ao Drive expirou. Saia e entre de novo para continuar.')
const opcoes = () => ({ signal: AbortSignal.timeout(18_000), redirect: 'manual' })
export const configurado = env => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)

export async function autorizar(env, destino) {
  if (!configurado(env)) throw new Falha(503, 'O login Google ainda não está configurado.')
  const estado = aleatorio()
  const verificador = aleatorio()
  const retorno = typeof destino === 'string' && /^#\/[a-z0-9-]{1,64}$/.test(destino) ? destino : ''
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: RETORNO, response_type: 'code',
    state: estado, scope: 'openid email profile ' + DRIVE, access_type: 'offline',
    prompt: 'select_account consent', code_challenge_method: 'S256', code_challenge: await digest(verificador),
  })
  return {
    login: { estado, verificador, retorno, expira: Date.now() + 600_000 },
    url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params,
  }
}

async function trocar(env, campos) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    ...opcoes(), method: 'POST', body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...campos,
    }),
  })
  if (!res.ok) throw expirou()
  const dados = await res.json()
  if (!dados.access_token || !Number.isFinite(dados.expires_in)) throw expirou()
  if (campos.grant_type === 'authorization_code' && !dados.scope?.split(' ').includes(DRIVE)) {
    throw new Falha(403, 'Autorize o acesso aos arquivos do Rabiscaí no Drive.')
  }
  return { acesso: dados.access_token, renovacao: dados.refresh_token ?? campos.refresh_token,
    expira: Date.now() + dados.expires_in * 1000 }
}

export async function identificar(env, login, codigo) {
  const tokens = await trocar(env, { grant_type: 'authorization_code', code: codigo, redirect_uri: RETORNO,
    code_verifier: login.verificador })
  const perfil = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    ...opcoes(), headers: { Authorization: 'Bearer ' + tokens.acesso },
  })
  if (!perfil.ok) throw expirou()
  const p = await perfil.json()
  if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 255 || !p.email || typeof p.email !== 'string' ||
      p.email.length > 320 || p.email_verified !== true) throw expirou()
  return { tokens, sub: p.sub, conta: { nome: String(p.name || p.email).trim().slice(0, 512) || p.email, email: p.email } }
}

export async function registrar(db, identidade) {
  const agora = new Date().toISOString()
  const { sub, conta } = identidade
  const resultado = await db.prepare(`
    INSERT INTO usuarios (google_sub, nome, email_verificado, primeiro_acesso_em, ultimo_acesso_em)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(google_sub) DO UPDATE SET
      nome = excluded.nome,
      email_verificado = excluded.email_verificado,
      ultimo_acesso_em = MAX(usuarios.ultimo_acesso_em, excluded.ultimo_acesso_em)
    WHERE usuarios.ultimo_acesso_em <= excluded.ultimo_acesso_em
  `).bind(sub, conta.nome, conta.email, agora, agora).run()
  if (!resultado.success) throw new Falha(503, 'Não foi possível concluir o cadastro.')
}

// Adaptador da mesma API usada pelo editor local. Não recebe IDs de arquivos do navegador.
export function clienteDrive(env, identidade, guardarTokens) {
  let tokens = identidade.tokens
  const renovar = async () => {
    if (!tokens.renovacao) throw expirou()
    tokens = await trocar(env, { grant_type: 'refresh_token', refresh_token: tokens.renovacao })
    await guardarTokens(tokens)
  }
  const pedir = async (caminho, init = {}, tentar = true) => {
    if (tokens.expira < Date.now() + 60_000) await renovar()
    const headers = new Headers(init.headers)
    headers.set('Authorization', 'Bearer ' + tokens.acesso)
    const res = await fetch('https://www.googleapis.com' + caminho, { ...init, ...opcoes(), headers })
    if (res.status === 401 && tentar) {
      await renovar()
      return pedir(caminho, init, false)
    }
    if (res.status === 401) throw expirou()
    if (res.status === 412) throw new Falha(409, 'O arquivo mudou no Drive. Baixe sua versão antes de reabrir.')
    if (res.status === 404) throw new Falha(404, 'Este arquivo não está mais na pasta do Fluxos.')
    if (res.status === 403) throw new Falha(403, 'Confira a permissão para os arquivos do Rabiscaí no Drive.')
    if (!res.ok) throw new Falha(502, 'O Drive não confirmou a operação. Tente de novo.')
    return res
  }
  return { conta: identidade.conta, pedir }
}
