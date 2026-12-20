// Sobe o Rabiscaí web em http://127.0.0.1:4331 com D1, Durable Objects, limite e e-mail simulados.
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const pasta = join(import.meta.dirname, '..')
// O mesmo D1 simulado de cloudflare.config.ts no modo de desenvolvimento.
const D1_LOCAL = '00000000-0000-4000-8000-000000000001'

// O cliente de desktop aceita volta para 127.0.0.1 em qualquer porta, sem mexer no console do Google.
const cliente = process.env.RABISCAI_GOOGLE_JSON ?? join(homedir(), '.config/fluxos/google.json')
const variaveis = join(pasta, '.dev.vars')
if (existsSync(cliente)) {
  const { client_id: id, client_secret: segredo } = JSON.parse(readFileSync(cliente, 'utf8')).installed ?? {}
  if (!id || !segredo) throw Error('O JSON do Google precisa ser de um cliente de desktop.')
  writeFileSync(variaveis, `GOOGLE_CLIENT_ID=${id}\nGOOGLE_CLIENT_SECRET=${segredo}\n`, { mode: 0o600 })
  chmodSync(variaveis, 0o600)
} else {
  console.warn('Sem cliente Google de desktop: o login com Google fica desligado.')
}

execFileSync('npx', ['cf', 'd1', 'migrations', 'apply', D1_LOCAL, '--local', '-m', 'development', '-q'], { cwd: pasta, stdio: 'inherit' })
console.warn('Os e-mails não saem daqui. O terminal mostra o caminho do arquivo com o texto de cada um.')
const servidor = spawn('npx', ['cf', 'dev'], { cwd: pasta, stdio: 'inherit' })
servidor.on('exit', codigo => process.exit(codigo ?? 0))
for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => servidor.kill(sinal))
