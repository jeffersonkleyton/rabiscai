import { Cloud, CloudCheck, HardDrive, Timer, UserRound, UserRoundCheck, type LucideIcon } from 'lucide-react';
import type { Sessao } from './api';
import type { Armazenamento, Permanente, QuadroResumo } from './tipos';

type Lugar = {
  grupo: string; icone: LucideIcon;
  /** Onde o item está, no cabeçalho do editor. */
  situacao: string; iconeSituacao: LucideIcon;
  vazio: string;
  /** A opção "sem pasta" na escolha de destino e a linha sobre onde fica uma pasta nova. */
  raiz: string; pasta: string;
  apagar: { menu: string; titulo: string; botao: string; texto: string };
};

/** O que a tela diz de cada lugar. Um lugar novo é uma linha aqui. */
export const LUGARES: Record<Armazenamento, Lugar> = {
  drive: {
    grupo: 'Google Drive', icone: Cloud, situacao: 'Salvo no Drive', iconeSituacao: CloudCheck,
    vazio: 'Nada nesta conta ainda.', raiz: 'Meu Drive / Fluxos', pasta: 'No Google Drive, dentro de Fluxos.',
    apagar: { menu: 'Mover para a lixeira', titulo: 'Mover para a lixeira?', botao: 'Mover para a lixeira', texto: 'vai para a lixeira do Google Drive.' },
  },
  conta: {
    grupo: 'Sua conta', icone: UserRound, situacao: 'Salvo na conta', iconeSituacao: UserRoundCheck,
    vazio: 'O que você criar aparece aqui.', raiz: 'Sua conta', pasta: 'Fica guardada na sua conta.',
    apagar: { menu: 'Apagar', titulo: 'Apagar de vez?', botao: 'Apagar', texto: 'será apagado de vez. Não dá para desfazer.' },
  },
  temporario: {
    grupo: 'Temporários', icone: Timer, situacao: 'Temporário', iconeSituacao: Timer,
    vazio: 'O que você criar aparece aqui.', raiz: 'Temporários', pasta: 'Esta pasta é temporária, como os rascunhos.',
    apagar: { menu: 'Descartar rascunho', titulo: 'Descartar rascunho?', botao: 'Descartar', texto: 'será descartado. Você não poderá recuperar as alterações temporárias.' },
  },
  local: {
    grupo: 'Neste Mac', icone: HardDrive, situacao: 'Neste Mac', iconeSituacao: HardDrive,
    vazio: '', raiz: '', pasta: '',
    apagar: { menu: 'Mover para a lixeira', titulo: 'Mover para a lixeira?', botao: 'Mover para a lixeira', texto: 'vai para a lixeira local do Rabiscaí.' },
  },
};

/** Onde salvar de vez um rascunho: o texto do botão e o que a caixa de confirmação diz. */
export const GUARDAR: Record<Permanente, { botao: string; titulo: string; depois: string }> = {
  drive: { botao: 'Salvar no Drive', titulo: 'Salvar no Google Drive', depois: 'Depois de salvar, as próximas edições vão direto para este arquivo no Drive.' },
  conta: { botao: 'Salvar na conta', titulo: 'Salvar na sua conta', depois: 'Depois de salvar, as próximas edições ficam guardadas na sua conta.' },
};

/** Os grupos da biblioteca, de cima para baixo. */
export const ORDEM: Armazenamento[] = ['drive', 'conta', 'temporario', 'local'];

export type Modo = {
  /** Onde nasce um item novo. */
  padrao: 'temporario' | Permanente;
  /** `entrar`: a conta tem Google, mas esta sessão entrou com senha e não tem acesso ao Drive. */
  drive: 'ligado' | 'entrar' | 'fora';
};

export function modoDa(s: Sessao): Modo {
  const google = s.web ? s.acesso === 'google' : !!s.conta;
  if (google) return { padrao: 'drive', drive: 'ligado' };
  if (s.acesso === 'senha') return { padrao: 'conta', drive: s.googleNaConta && s.configurado ? 'entrar' : 'fora' };
  return { padrao: 'temporario', drive: 'fora' };
}

/** Um grupo vazio só aparece quando é o lugar padrão ou quando o Drive pede login. */
export const mostrarVazio = (lugar: Armazenamento, modo: Modo) =>
  lugar === modo.padrao || (lugar === 'drive' && modo.drive === 'entrar');

export const podeGuardar = (q: QuadroResumo) => q.armazenamento === 'temporario' || q.armazenamento === 'local';

/** Sem login, o destino só existe depois de entrar: na web pela tela de entrada, no Mac pelo Google. */
export function guardar(s: Sessao, modo = modoDa(s)): { destino?: Permanente; botao: string } {
  if (modo.padrao !== 'temporario') return { destino: modo.padrao, botao: GUARDAR[modo.padrao].botao };
  return { botao: s.web ? 'Entrar para salvar' : GUARDAR.drive.botao };
}
