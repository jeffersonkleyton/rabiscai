import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { api } from './api';
import { erroDe } from './Controles';
import type { Quadro, QuadroResumo } from './tipos';
import { salvarComRevisao, type Conteudo } from './revisao';

export function useSalvamento(quadro: Quadro, valor: Conteudo, animando: RefObject<boolean>,
  viewport: (() => NonNullable<Quadro['viewport']>) | undefined, onSalvo: (q: QuadroResumo) => void) {
  const atual = useRef(valor);
  atual.current = valor;
  const original = useRef({ ...valor, nomeNoDrive: valor.nome });
  const versao = useRef(quadro.versao);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emCurso = useRef<Promise<boolean> | null>(null);
  const [erro, falha] = useState('');
  const [gravando, gravar] = useState(false);

  const documentoAtual = useCallback((): Quadro => {
    const { serial, nome } = atual.current;
    return { id: quadro.id, armazenamento: quadro.armazenamento, nome: nome.trim() || 'Sem título', atualizadoEm: new Date().toISOString(),
      ...JSON.parse(serial), ...(viewport && { viewport: viewport() }), versao: versao.current };
  }, [quadro.id, quadro.armazenamento, viewport]);
  const pendente = useCallback(() => atual.current.serial !== original.current.serial || atual.current.nome !== original.current.nome, []);
  const cancelar = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  // Um PUT de cada vez. Mudanças feitas enquanto o Drive responde ficam para a próxima revisão.
  const salvar = useCallback(async (aoSair = false): Promise<boolean> => {
    cancelar();
    if (emCurso.current && !await emCurso.current) return false;
    if (animando.current || !pendente()) return true;
    if (emCurso.current) return emCurso.current;
    const { serial, nome } = atual.current;
    gravar(true);
    const operacao = salvarComRevisao(api, documentoAtual(), original.current, aoSair).then(r => {
      versao.current = r.versao;
      original.current = { serial, nome, nomeNoDrive: r.nome };
      onSalvo(r);
      falha('');
      return true;
    }).catch(e => { falha(erroDe(e)); return false; }).finally(() => {
      gravar(false);
      emCurso.current = null;
    });
    emCurso.current = operacao;
    const ok = await operacao;
    if (ok && pendente() && !aoSair) return salvar();
    return ok;
  }, [animando, cancelar, documentoAtual, onSalvo, pendente]);

  // Mover a câmera nunca deve salvar uma animação parcial nem criar uma cópia de um arquivo local.
  useEffect(() => {
    if (!animando.current && pendente()) timer.current = setTimeout(() => void salvar(), 550);
    return cancelar;
  }, [valor.serial, valor.nome, animando, pendente, salvar, cancelar]);
  useEffect(() => {
    const aoSair = (ev: BeforeUnloadEvent) => {
      if (!animando.current && pendente()) {
        void salvar(true);
        ev.preventDefault();
        ev.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', aoSair);
    return () => window.removeEventListener('beforeunload', aoSair);
  }, [animando, pendente, salvar]);

  const receber = useCallback((s: string, nome: string, revisao?: string) => {
    original.current = { serial: s, nome, nomeNoDrive: nome };
    versao.current = revisao;
    falha('');
  }, []);
  const conflito = useCallback(() => {
    cancelar();
    falha('Outra tela salvou uma versão nova. Baixe a sua antes de reabrir.');
  }, [cancelar]);

  return { atual, salvar, pendente, gravando, erro, receber, conflito, documentoAtual };
}
