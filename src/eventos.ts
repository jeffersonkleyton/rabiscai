import type { Evento } from './eventosTipos';

export const CLIENTE = 'tela-' + crypto.randomUUID().slice(0, 8);

type Notificacao = Evento | { tipo: 'reconectado' | 'desconectado' };
type Ouvinte = (evento: Notificacao) => void;
const ouvintes = new Set<Ouvinte>();
let encerrar: (() => void) | undefined;

function avisar(evento: Notificacao) {
  for (const ouvir of ouvintes) ouvir(evento);
}

function conectarLocal() {
  const fonte = new EventSource('/api/eventos');
  let interrompido = false;
  fonte.onmessage = m => avisar(JSON.parse(m.data));
  fonte.onerror = () => {
    interrompido = true;
    avisar({ tipo: 'desconectado' });
  };
  fonte.onopen = () => {
    if (interrompido) avisar({ tipo: 'reconectado' });
    interrompido = false;
  };
  return () => fonte.close();
}

function conectarWeb() {
  let encerrado = false;
  let socket: WebSocket | undefined;
  let timer: number | undefined;
  let tentativas = 0;
  function reagendar() {
    if (encerrado) return;
    if (!tentativas) avisar({ tipo: 'desconectado' });
    const espera = Math.min(15000, 750 * 2 ** Math.min(tentativas++, 5)) + Math.random() * 250;
    timer = window.setTimeout(conectar, espera);
  }
  async function conectar() {
    try {
      // Login, saída e expiração podem trocar o cookie de todas as abas.
      if (tentativas) {
        const r = await fetch('/api/sessao', { headers: { 'x-origem': CLIENTE }, cache: 'no-store' });
        if (!r.ok) return reagendar();
        if (encerrado) return;
      }
      socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/eventos');
      socket.onmessage = m => avisar(JSON.parse(m.data));
      socket.onopen = () => {
        if (tentativas) avisar({ tipo: 'reconectado' });
        tentativas = 0;
      };
      socket.onclose = reagendar;
    } catch { reagendar(); }
  }
  void conectar();
  return () => {
    encerrado = true;
    clearTimeout(timer);
    if (socket) {
      socket.onopen = socket.onclose = socket.onmessage = null;
      socket.close();
    }
  };
}

export function assinar(ouvir: Ouvinte) {
  ouvintes.add(ouvir);
  encerrar ??= import.meta.env.VITE_FLUXOS_WEB ? conectarWeb() : conectarLocal();
  return () => {
    ouvintes.delete(ouvir);
    if (!ouvintes.size) { encerrar?.(); encerrar = undefined; }
  };
}
