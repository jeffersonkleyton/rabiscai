// Somente no processo de teste do SDK. Desvia as chamadas do conector para o
// Worker simulado e falha se ele tentar enviar a credencial para outro domínio.
import assert from 'node:assert/strict'
const enviar = globalThis.fetch
const local = new URL(process.env.PONTE_FLUXOS)
assert.equal(local.hostname, '127.0.0.1')
globalThis.fetch = (input, options) => {
  const url = new URL(input)
  assert.equal(url.origin, 'https://fluxos.prismapps.com.br')
  assert.equal(options.redirect, 'error')
  assert.equal(options.headers['x-origem'], 'mcp')
  assert.equal(options.headers['x-fluxos-sessao'], undefined)
  assert.equal(options.headers.authorization, 'Bearer ' + process.env.FLUXOS_MCP_TOKEN)
  return enviar(new URL(url.pathname, local), options)
}
