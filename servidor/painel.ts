import { iconeDoPainel } from './simbolos.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { modoDe } from '../src/modos.ts';
import { desenharForma } from '../src/rabisco.ts';
import { CORES, documento, ehDesenho, type Quadro, type QuadroDesenho } from '../src/tipos.ts';
import { fluxo } from './eventos.ts';
import { Falha, ID, validar } from './dados.ts';

// O painel do Capivara recebe dados de desenho, nunca scripts, HTML ou acesso à biblioteca.
// Cada referência vale só para uma tela publicada pelo conector e só para leitura, sem acesso aos demais quadros.
type Painel = { quadro: QuadroDesenho; clientes: Set<ServerResponse>; visto: number };
const ativos = new Map<string, Painel>();
const validade = 12 * 60 * 60 * 1000;
const permitidos = new Set(['http://localhost:7360', 'http://127.0.0.1:7360']);

function cena(q: Painel['quadro']) {
  const caixas = new Map(q.nodes.map((n) => [n.id, { x: n.position.x, y: n.position.y, w: n.width!, h: n.height! }]));
  const pares = new Set(q.edges.map((e) => JSON.stringify([e.source, e.target])));
  const formas = q.nodes.map(n => ({
    id: n.id, tinta: CORES[n.data.cor].texto,
    tracos: [...desenharForma(n.data.forma, n.width!, n.height!, n.data.cor, n.id), ...iconeDoPainel(n)],
  }));
  const cores = new Map(q.nodes.map((n) => [n.id, n.data.cor]));
  const { ligacao } = modoDe(q.tipo);
  const setas = q.edges.map(({ id, source, target, data }) => {
    const a = caixas.get(source)!;
    const b = caixas.get(target)!;
    const outras = [...caixas.values()].filter((c) => c !== a && c !== b);
    const { rotuloX, rotuloY, linha, ponta } = ligacao({
      a, b, outras, temIda: pares.has(JSON.stringify([target, source])),
      id, corDestino: cores.get(target)!, selecionada: false, tracejada: !!data?.tracejada,
    });
    return { id, rotuloX, rotuloY, linha, ponta };
  });
  return 'data: ' + JSON.stringify({ quadro: documento(q), formas, setas }) + '\n\n';
}

export function publicar(ref: string, quadro: Quadro) {
  if (!/^[a-f0-9]{36}$/.test(ref) || !ID.test(quadro?.id) || typeof quadro.atualizadoEm !== 'string') {
    throw new Falha(400, 'Quadro inválido.');
  }
  const dados = { ...validar(quadro), id: quadro.id, atualizadoEm: quadro.atualizadoEm };
  if (!ehDesenho(dados)) throw new Falha(400, 'O painel mostra só quadros de desenho.');
  const p = ativos.get(ref) ?? { quadro: dados, clientes: new Set<ServerResponse>(), visto: 0 };
  if (p.quadro.id !== dados.id) throw new Falha(409, 'Referência em uso.');
  p.quadro = dados;
  p.visto = Date.now();
  ativos.set(ref, p);
  if (p.clientes.size) {
    const linha = cena(dados);
    for (const res of p.clientes) res.write(linha);
  }
  for (const [k, antigo] of ativos) {
    if (k !== ref && !antigo.clientes.size && (ativos.size > 100 || Date.now() - antigo.visto > validade)) ativos.delete(k);
  }
}

export function assistir(req: IncomingMessage, res: ServerResponse, ref: string) {
  const origem = req.headers.origin ?? '';
  const desktop = origem === 'null' && /\bElectron\//.test(req.headers['user-agent'] ?? '');
  if (!permitidos.has(origem) && !desktop) throw new Falha(403, 'Abra o painel pelo Capivara.');
  res.setHeader('Access-Control-Allow-Origin', origem);
  res.setHeader('Vary', 'Origin');
  const p = ativos.get(ref);
  if (!p || (!p.clientes.size && Date.now() - p.visto > validade)) {
    ativos.delete(ref);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    return res.end('event: fim\ndata: {}\n\n');
  }
  const linha = cena(p.quadro);
  p.clientes.add(res);
  fluxo(req, res, () => { p.clientes.delete(res); p.visto = Date.now(); });
  res.write(linha);
}
