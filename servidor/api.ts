import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect } from 'vite';
import { ErroOperacao } from '../src/operacoes.ts';
import { Falha, ID, MAX_BYTES } from './dados.ts';
import { ativar, espaco, type Espaco } from './espaco.ts';
import { autorizar, cliente, configurar, Google } from './google.ts';
import { Drive } from './drive.ts';
import { pedirIa } from './ia.ts';
import { assistir, publicar } from './painel.ts';

async function corpo(req: IncomingMessage) {
  const blocos: Buffer[] = [];
  let tamanho = 0;
  for await (const parte of req) {
    tamanho += parte.length;
    if (tamanho > MAX_BYTES + 4096) throw new Falha(413, 'O arquivo ultrapassa 4 MB.');
    blocos.push(parte);
  }
  try {
    const d = JSON.parse(Buffer.concat(blocos).toString('utf8') || '{}');
    if (d && typeof d === 'object' && !Array.isArray(d)) return d;
  } catch { /* mensagem sem dados da requisição */ }
  throw new Falha(400, 'JSON inválido.');
}

function responder(res: ServerResponse, status: number, dados?: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(dados === undefined ? '' : JSON.stringify(dados));
}

async function retorno(e: Espaco, url: URL, res: ServerResponse) {
  const params = url.searchParams;
  const a = e.login;
  const voltar = (resultado: string) => {
    res.writeHead(303, { Location: '/?google=' + resultado + (a?.retorno || ''), 'Referrer-Policy': 'no-referrer' });
    res.end();
  };
  if (!a || a.estado !== params.get('state') || a.expira < Date.now() || url.origin + url.pathname !== a.redirecionamento) {
    return voltar('expirou');
  }
  e.login = undefined;
  const code = params.get('code');
  if (!code || params.has('error')) return voltar('cancelado');
  try {
    const google = await Google.entrar(a, code);
    const drive = await Drive.conectar(google);
    e.drive?.google.sair();
    e.drive = drive;
    ativar(e);
    e.eventos.emitir({ tipo: 'sessao' });
    voltar('ok');
  } catch (erro) {
    voltar(erro instanceof Falha && erro.status === 403 ? 'permissao' : 'falhou');
  }
}

export const api: Connect.NextHandleFunction = async (req, res, next) => {
  const host = req.headers.host ?? '';
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host)) return responder(res, 403);
  const origemApp = 'http://' + host;
  const url = new URL(req.url ?? '/', origemApp);
  const callback = url.pathname === '/api/google/retorno' ||
    (url.pathname === '/' && url.searchParams.has('state') && (url.searchParams.has('code') || url.searchParams.has('error')));
  if (!url.pathname.startsWith('/api/') && !callback) return next();
  const [grupo, id, sub, extra] = url.pathname.split('/').filter(Boolean).slice(1);
  const metodo = req.method ?? 'GET';
  const origem = String(req.headers['x-origem'] ?? '').slice(0, 80);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  try {
    if (grupo === 'painel' && id && !sub && metodo === 'GET') {
      assistir(req, res, id);
      return;
    }
    if (url.origin !== origemApp || extra || (req.headers.origin && req.headers.origin !== origemApp) ||
        (metodo !== 'GET' && (!origem || !req.headers['content-type']?.startsWith('application/json')))) {
      return responder(res, 403, { erro: 'Requisição não permitida.' });
    }
    if (grupo === 'painel' && !id && metodo === 'POST' && origem === 'capivara' &&
        !req.headers.origin && !req.headers['sec-fetch-site'] && !req.headers['sec-fetch-dest']) {
      const { ref, quadro } = await corpo(req);
      publicar(ref, quadro);
      return responder(res, 204);
    }
    const e = espaco(req, res);
    if (callback && metodo === 'GET') return await retorno(e, url, res);

    if (grupo === 'eventos') return e.eventos.assinar(req, res);
    if (grupo === 'sessao' && metodo === 'GET') {
      return responder(res, 200, {
        configurado: !!(await cliente()), conta: e.drive?.google.conta ?? null, pastaDrive: e.drive?.link,
      });
    }
    if (grupo === 'google' && metodo === 'POST') {
      if (id === 'configurar') {
        await configurar(await corpo(req));
        return responder(res, 204);
      }
      if (id === 'entrar') {
        const { retorno } = await corpo(req);
        const hash = typeof retorno === 'string' && /^#\/[a-z0-9-]{1,64}$/.test(retorno) ? retorno : '';
        e.login = await autorizar(origemApp, hash);
        return responder(res, 200, { url: e.login.url });
      }
    }
    if (grupo === 'conta' && id === 'sair' && metodo === 'POST') {
      await e.enfileirar(async () => e.sair());
      return responder(res, 204);
    }
    if (grupo === 'biblioteca' && metodo === 'GET') {
      return responder(res, 200, await e.enfileirar(() => e.listar()));
    }
    if (grupo === 'aberto') {
      if (metodo === 'POST') {
        const { quadroId } = await corpo(req);
        if (quadroId && !ID.test(quadroId)) return responder(res, 400);
        e.aberto = quadroId || null;
        ativar(e);
        return responder(res, 204);
      }
      return responder(res, 200, { quadroId: e.aberto });
    }
    if (grupo === 'ia' && metodo === 'POST') {
      const { quadroId, pedido } = await corpo(req);
      if (!ID.test(quadroId ?? '') || !String(pedido ?? '').trim()) return responder(res, 400);
      const ok = pedirIa(e, quadroId, String(pedido));
      return responder(res, ok ? 202 : 409, ok ? undefined : { erro: 'A IA ainda está trabalhando neste quadro.' });
    }
    if (id && !ID.test(id)) return responder(res, 400, { erro: 'Identificador inválido.' });
    if (grupo === 'pastas') {
      if (!id && metodo === 'GET') return responder(res, 200, (await e.enfileirar(() => e.listar())).pastas);
      if ((!id && metodo === 'POST') || (id && (metodo === 'PUT' || metodo === 'DELETE'))) {
        const { nome, temporaria } = await corpo(req);
        if (metodo !== 'DELETE' && typeof nome !== 'string') return responder(res, 400);
        const r = await e.enfileirar(() => e.pasta(id, metodo === 'DELETE' ? null : nome, !!temporaria));
        return responder(res, r ? 201 : 204, r);
      }
    }
    if (grupo !== 'quadros') return responder(res, 404);
    if (!id) {
      if (metodo === 'GET') return responder(res, 200, (await e.enfileirar(() => e.listar())).quadros);
      if (metodo !== 'POST') return responder(res, 405);
      const d = await corpo(req);
      const dados = d.documento ?? { nome: String(d.nome || 'Sem título'), tipo: d.tipo, nodes: [], edges: [], blocos: d.blocos };
      const q = await e.enfileirar(() => e.criar(dados, d.abrir !== false, d.pastaId || undefined, !!d.temporario));
      return responder(res, 201, q);
    }
    if (sub === 'operacoes' && metodo === 'POST') {
      const { operacoes } = await corpo(req);
      if (!Array.isArray(operacoes) || !operacoes.length || operacoes.length > 3000) {
        return responder(res, 400, { erro: 'Envie de 1 a 3000 operações.' });
      }
      const r = await e.enfileirar(() => e.aplicar(id, operacoes, origem));
      return responder(res, 200, r);
    }
    if (sub === 'blocos' && metodo === 'POST') {
      const { blocos, versao } = await corpo(req);
      return responder(res, 200, await e.enfileirar(() => e.escreverBlocos(id, blocos, versao, origem)));
    }
    if (sub === 'mover' && metodo === 'POST') {
      const { pastaId, destino } = await corpo(req);
      return responder(res, 200, await e.enfileirar(() => e.mover(id, pastaId || undefined, destino === 'drive')));
    }
    if (sub === 'mostrar' && metodo === 'POST') {
      const q = await e.ler(id);
      e.aberto = id;
      e.eventos.emitir({ tipo: 'abrir', quadroId: id });
      return responder(res, 200, { nome: q.nome });
    }
    if (sub) return responder(res, 404);
    if (metodo === 'GET') return responder(res, 200, await e.ler(id));
    if (metodo === 'PUT') {
      const q = await corpo(req);
      if (q.id !== id) return responder(res, 400, { erro: 'Identificador divergente.' });
      return responder(res, 200, await e.enfileirar(() => e.salvar(id, q, origem)));
    }
    if (metodo === 'DELETE') {
      await e.enfileirar(() => e.apagar(id));
      return responder(res, 204);
    }
    responder(res, 405);
  } catch (erro) {
    if (res.headersSent) return res.end();
    if (erro instanceof Falha) return responder(res, erro.status, { erro: erro.message });
    if (erro instanceof ErroOperacao) return responder(res, 400, { erro: erro.message });
    responder(res, 502, { erro: 'Não foi possível concluir a operação. Confira a conexão e tente novamente.' });
  }
};
