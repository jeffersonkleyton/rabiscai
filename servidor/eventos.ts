import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Evento } from '../src/eventosTipos.ts';

export function fluxo(req: IncomingMessage, res: ServerResponse, aoSair: () => void) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
    Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  res.write(': conectado\n\n');
  const pulso = setInterval(() => res.write(': pulso\n\n'), 20000);
  req.on('close', () => { clearInterval(pulso); aoSair(); });
}

export class Eventos {
  private telas = new Set<ServerResponse>();

  emitir(evento: Evento) {
    const linha = 'data: ' + JSON.stringify(evento) + '\n\n';
    for (const res of this.telas) res.write(linha);
  }

  assinar(req: IncomingMessage, res: ServerResponse) {
    this.telas.add(res);
    fluxo(req, res, () => this.telas.delete(res));
  }

  get ativo() { return this.telas.size > 0; }
}
