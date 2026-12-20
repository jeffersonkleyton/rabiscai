import { Response } from 'miniflare'
import { createHash, randomUUID } from 'node:crypto'
import { site } from './ambiente.mjs'

export const escopo = 'https://www.googleapis.com/auth/drive.file'

// Toda saída de rede do Worker de teste termina aqui, inclusive tráfego inesperado.
export function provedor() {
  const perfis = new Map()
  const verificadores = new Map()
  const arquivos = new Map()
  const documentos = new Map()
  const falha = (status = 400) => Response.json({ erro: 'Requisição inválida' }, { status })
  async function handler(req) {
    const u = new URL(req.url)
    if (u.origin === 'https://oauth2.googleapis.com' && u.pathname === '/token') {
      const p = new URLSearchParams(await req.text())
      if (p.get('client_id') !== 'fluxos.example.test' || p.get('client_secret') !== 'ficticio') return falha()
      if (p.get('grant_type') === 'refresh_token') {
        const codigo = p.get('refresh_token')
        if (!perfis.has(codigo)) return falha(401)
        return Response.json({ access_token: codigo, expires_in: 3600 })
      }
      const codigo = p.get('code')
      if (!perfis.has(codigo) || p.get('redirect_uri') !== site + '/api/google/retorno') return falha()
      verificadores.set(codigo, createHash('sha256').update(p.get('code_verifier')).digest('base64url'))
      const scope = perfis.get(codigo).scope ?? escopo
      return Response.json({ access_token: codigo, refresh_token: codigo, scope, expires_in: 3600 })
    }
    const chave = req.headers.get('authorization')?.slice(7)
    const perfil = perfis.get(chave)
    if (!perfil) return falha(401)
    if (u.origin === 'https://openidconnect.googleapis.com' && u.pathname === '/v1/userinfo') return Response.json(perfil)
    const path = /^(\/upload)?\/drive\/v3\/files(?:\/([a-z0-9-]+))?$/.exec(u.pathname)
    if (u.origin !== 'https://www.googleapis.com' || !path) return falha(404)
    if (perfil.driveFora) return falha(503)
    if (!arquivos.has(perfil.sub)) arquivos.set(perfil.sub, new Map())
    const drive = arquivos.get(perfil.sub)
    const id = path[2]
    const atual = drive.get(id)
    if (id && !atual) return falha(404)
    if (req.method === 'GET') {
      if (id) return Response.json(u.searchParams.get('alt') === 'media' ? documentos.get(id) : atual,
        { headers: { ETag: '"' + atual.version + '"' } })
      const q = u.searchParams.get('q')
      const pai = /'([^']+)' in parents/.exec(q)?.[1]
      const files = [...drive.values()].filter(a => !a.trashed && (!pai || a.parents.includes(pai)) &&
        (!q.includes("value='raiz'") || a.appProperties.tipo === 'raiz'))
      return Response.json({ files })
    }
    let meta, conteudo
    if (path[1]) {
      const partes = (await req.text()).split('--' + req.headers.get('content-type').split('boundary=')[1])
      ;[meta, conteudo] = partes.slice(1, 3).map(parte => JSON.parse(parte.split('\r\n\r\n')[1]))
    } else meta = await req.json()
    const arquivo = { ...atual, ...meta, id: id ?? randomUUID(), modifiedTime: new Date().toISOString(),
      version: String(Number(atual?.version || 0) + 1) }
    if (u.searchParams.has('addParents')) arquivo.parents = [u.searchParams.get('addParents')]
    if (meta.appProperties?.tipo === 'raiz') arquivo.webViewLink = 'https://drive.google.com/drive/folders/' + perfil.sub
    if (conteudo) documentos.set(arquivo.id, conteudo)
    drive.set(arquivo.id, arquivo)
    return Response.json(arquivo)
  }
  return { handler, perfis, verificadores, arquivos }
}
