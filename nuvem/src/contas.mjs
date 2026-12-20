import { Buffer } from 'node:buffer'
import { Falha } from '../../servidor/dados.ts'
import { aleatorio, digest } from './seguranca.mjs'

// O workerd não aceita mais de 100 mil iterações. O formato guarda os parâmetros para trocá-los depois.
const ITERACOES = 100_000
const TENTATIVAS = 5
const BLOQUEIO = 15 * 60_000
const VALIDADE_LINK = 60 * 60_000
const INTERVALO_LINK = 5 * 60_000

export const INCORRETOS = 'E-mail ou senha incorretos.'
export const LINK_INVALIDO = 'Este link expirou ou já foi usado.'
export const OUTRA_CONTA = 'Este link é de outra conta. Saia da conta atual e abra o link de novo.'

export function lerEmail(valor) {
  const email = typeof valor === 'string' ? valor.trim().normalize('NFC').toLowerCase() : ''
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Falha(400, 'Digite um e-mail válido.')
  return email
}

export function lerSenha(valor) {
  const tamanho = typeof valor === 'string' ? [...valor].length : 0
  if (tamanho < 8 || tamanho > 128) throw new Falha(400, 'Use uma senha de 8 a 128 caracteres.')
  return valor
}

export function lerNome(valor) {
  const nome = typeof valor === 'string' ? valor.trim().normalize('NFC') : ''
  if (!nome || nome.length > 100 || [...nome].some(c => c.charCodeAt(0) < 32)) throw new Falha(400, 'Digite seu nome.')
  return nome
}

async function derivar(senha, sal, iteracoes = ITERACOES) {
  const chave = await crypto.subtle.importKey('raw', Buffer.from(senha.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
  return Buffer.from(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, chave, 256))
}

export async function cifrarSenha(senha) {
  const sal = crypto.getRandomValues(new Uint8Array(16))
  return ['pbkdf2-sha256', ITERACOES, Buffer.from(sal).toString('base64url'), (await derivar(senha, sal)).toString('base64url')].join('$')
}

const FALSA = 'pbkdf2-sha256$' + ITERACOES + '$AAAAAAAAAAAAAAAAAAAAAA$' + 'A'.repeat(43)

// Um e-mail sem conta (ou sem senha) passa pela mesma derivação, para o tempo não revelar quem tem cadastro.
export async function conferirSenha(guardada, senha) {
  const [esquema, iteracoes, sal, hash] = (guardada ?? FALSA).split('$')
  if (esquema !== 'pbkdf2-sha256') return false
  const esperado = Buffer.from(hash, 'base64url')
  const obtido = await derivar(senha, Buffer.from(sal, 'base64url'), Number(iteracoes))
  return !!guardada && esperado.length === obtido.length && crypto.subtle.timingSafeEqual(esperado, obtido)
}

const agoraIso = () => new Date().toISOString()
const novoId = () => crypto.randomUUID()

export const resumoConta = (linha, metodo) => ({
  id: linha.id, nome: linha.nome, email: linha.email, metodo, geracao: linha.geracao, google: !!linha.google_sub,
})

export async function cadastrar(db, dados) {
  const nome = lerNome(dados.nome)
  const email = lerEmail(dados.email)
  const senha = await cifrarSenha(lerSenha(dados.senha))
  const agora = agoraIso()
  const linha = await db.prepare(`
    INSERT INTO contas (id, email, nome, senha, primeiro_acesso_em, ultimo_acesso_em) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(email) DO NOTHING RETURNING *
  `).bind(novoId(), email, nome, senha, agora, agora).first()
  if (!linha) throw new Falha(409, 'Já existe uma conta com este e-mail.')
  return linha
}

export async function entrarComSenha(db, dados) {
  const email = typeof dados.email === 'string' ? dados.email.trim().normalize('NFC').toLowerCase() : ''
  const senha = typeof dados.senha === 'string' && dados.senha.length <= 512 ? dados.senha : ''
  const linha = email.length <= 320 && await db.prepare('SELECT * FROM contas WHERE email = ?').bind(email).first()
  const certa = await conferirSenha(linha?.senha, senha)
  const agora = Date.now()
  // O bloqueio é decidido no UPDATE, porque logins simultâneos leram a linha antes da derivação.
  // Durante o bloqueio, a resposta é a mesma de uma senha errada, para não revelar que o e-mail existe.
  if (!certa) {
    // Sem conta ou sem senha, o id vazio não acha linha, e toda recusa faz as mesmas idas ao banco.
    await db.prepare(`
      UPDATE contas SET
        falhas = CASE WHEN falhas + 1 >= ?1 THEN 0 ELSE falhas + 1 END,
        bloqueio_ate = CASE WHEN falhas + 1 >= ?1 THEN ?2 ELSE bloqueio_ate END
      WHERE id = ?3 AND (bloqueio_ate IS NULL OR bloqueio_ate <= ?4)
    `).bind(TENTATIVAS, agora + BLOQUEIO, linha?.senha ? linha.id : '', agora).run()
    throw new Falha(401, INCORRETOS)
  }
  // Exigir o hash conferido recusa o login se uma redefinição ou o Google trocou a senha durante a derivação.
  const entrou = await db.prepare(`
    UPDATE contas SET falhas = 0, bloqueio_ate = NULL, ultimo_acesso_em = ?1
    WHERE id = ?2 AND senha = ?3 AND (bloqueio_ate IS NULL OR bloqueio_ate <= ?4) RETURNING *
  `).bind(new Date(agora).toISOString(), linha.id, linha.senha, agora).first()
  if (!entrou) throw new Falha(401, INCORRETOS)
  return entrou
}

export async function geracaoAtual(db, id) {
  return db.prepare('SELECT geracao FROM contas WHERE id = ?').bind(id).first('geracao')
}

// `aviso` é o código que o retorno do Google mostra para cada recusa.
const recusa = (aviso, mensagem) => Object.assign(new Falha(409, mensagem), { aviso })

// Regras do login com Google sobre um e-mail que o Google já confirmou.
export async function entrarComGoogle(db, { sub, conta: { nome, email: bruto } }) {
  const email = lerEmail(bruto)
  const agora = agoraIso()
  const porSub = await db.prepare('UPDATE contas SET ultimo_acesso_em = ? WHERE google_sub = ? RETURNING *').bind(agora, sub).first()
  if (porSub) return { linha: porSub, senhaRemovida: false }
  const existente = await db.prepare('SELECT * FROM contas WHERE email = ?').bind(email).first()
  if (existente?.google_sub) throw recusa('outra', 'Este e-mail já está ligado a outra conta Google.')
  if (existente) {
    // Quem criou a senha nunca provou ser dono do e-mail. A senha sai e as outras sessões encerram.
    const limpar = !existente.email_confirmado
    const linha = await db.prepare(`
      UPDATE contas SET google_sub = ?1, email_confirmado = 1, ultimo_acesso_em = ?2,
        senha = CASE WHEN ?3 THEN NULL ELSE senha END,
        geracao = CASE WHEN ?3 THEN geracao + 1 ELSE geracao END,
        redefinicao = CASE WHEN ?3 THEN NULL ELSE redefinicao END,
        redefinicao_expira = CASE WHEN ?3 THEN NULL ELSE redefinicao_expira END
      WHERE id = ?4 AND google_sub IS NULL RETURNING *
    `).bind(sub, agora, limpar ? 1 : 0, existente.id).first()
    if (!linha) throw recusa('repetir', 'Tente entrar de novo.')
    return { linha, senhaRemovida: limpar && !!existente.senha }
  }
  const nova = await db.prepare(`
    INSERT INTO contas (id, email, nome, google_sub, email_confirmado, primeiro_acesso_em, ultimo_acesso_em)
    VALUES (?, ?, ?, ?, 1, ?, ?) ON CONFLICT DO NOTHING RETURNING *
  `).bind(novoId(), email, nome, sub, agora, agora).first()
  if (!nova) throw recusa('repetir', 'Tente entrar de novo.')
  return { linha: nova, senhaRemovida: false }
}

// Um pedido dentro do intervalo mantém o link anterior válido e não envia outro e-mail.
export async function pedirRedefinicao(db, valor) {
  let email
  try { email = lerEmail(valor) } catch { return null }
  const token = aleatorio()
  const agora = Date.now()
  const linha = await db.prepare(`
    UPDATE contas SET redefinicao = ?1, redefinicao_expira = ?2, redefinicao_enviada_em = ?3
    WHERE email = ?4 AND (redefinicao_enviada_em IS NULL OR redefinicao_enviada_em <= ?5)
    RETURNING email
  `).bind(await digest(token), agora + VALIDADE_LINK, agora, email, agora - INTERVALO_LINK).first()
  return linha && { ...linha, token }
}

const lerToken = valor => typeof valor === 'string' && /^[\w-]{43}$/.test(valor) ? valor : null

/** A conta de um link válido, sem gastar o link. */
export async function contaDoLink(db, valor) {
  const token = lerToken(valor)
  const linha = token && await db.prepare('SELECT id, email FROM contas WHERE redefinicao = ? AND redefinicao_expira > ?')
    .bind(await digest(token), Date.now()).first()
  if (!linha) throw new Falha(400, LINK_INVALIDO)
  return linha
}

export async function redefinir(db, dados) {
  const token = lerToken(dados.token)
  const senha = lerSenha(dados.senha)
  if (!token) throw new Falha(400, LINK_INVALIDO)
  const cifrada = await cifrarSenha(senha)
  const linha = await db.prepare(`
    UPDATE contas SET senha = ?1, geracao = geracao + 1, falhas = 0, bloqueio_ate = NULL, email_confirmado = 1,
      redefinicao = NULL, redefinicao_expira = NULL, ultimo_acesso_em = ?2
    WHERE redefinicao = ?3 AND redefinicao_expira > ?4 RETURNING *
  `).bind(cifrada, agoraIso(), await digest(token), Date.now()).first()
  if (!linha) throw new Falha(400, LINK_INVALIDO)
  return linha
}
