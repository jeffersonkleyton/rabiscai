import { FileText, Network, Workflow, type LucideIcon } from 'lucide-react';
import type { TipoQuadro } from './tipos';

/** O que a biblioteca mostra de cada tipo de item. Um tipo novo é uma linha aqui e outra em TIPOS_QUADRO. */
export const ITENS: Record<TipoQuadro, {
  nome: string; novo: string; descricao: string; icone: LucideIcon;
  /** Um item novo criado na tela já abre pronto para escrever. */
  comecarSozinho: boolean;
}> = {
  fluxo: { nome: 'Fluxograma', novo: 'Novo fluxo', descricao: 'Etapas ligadas por setas', icone: Workflow, comecarSozinho: false },
  mapa: { nome: 'Mapa mental', novo: 'Novo mapa mental', descricao: 'Ramos a partir de um tema', icone: Network, comecarSozinho: true },
  doc: { nome: 'Documento', novo: 'Novo documento', descricao: 'Texto com títulos, listas e tabelas', icone: FileText, comecarSozinho: true },
};
