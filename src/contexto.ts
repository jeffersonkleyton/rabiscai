import { createContext, useContext } from 'react';
import type { AcaoTecla, Modo } from './modos';
import type { Lado } from './tipos';

type EditorContexto = {
  editandoId: string | null;
  setEditandoId: (id: string | null) => void;
  criarVizinho: (origemId: string, lado: Lado) => void;
  recentes: ReadonlySet<string>;
  nascendo: ReadonlySet<string>;
  modo: Modo;
  executar: (acao: AcaoTecla, id: string) => void;
  confirmarTexto: (id: string, texto: string) => void;
};

export const EditorCtx = createContext<EditorContexto | null>(null);

export function useEditor() {
  const ctx = useContext(EditorCtx);
  if (!ctx) throw new Error('useEditor fora do Editor');
  return ctx;
}
