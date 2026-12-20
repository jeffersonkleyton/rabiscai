import type { Op } from './operacoes.ts';

export type EstadoIa = 'pensando' | 'trabalhando' | 'pronto' | 'erro';

export type Evento =
  | { tipo: 'lista' }
  | { tipo: 'sessao' }
  | { tipo: 'abrir'; quadroId: string }
  | { tipo: 'salvo'; quadroId: string; origem: string }
  | { tipo: 'operacoes'; quadroId: string; operacoes: Op[]; origem: string; versao: string }
  | { tipo: 'ia'; quadroId: string; estado: EstadoIa; texto: string };
