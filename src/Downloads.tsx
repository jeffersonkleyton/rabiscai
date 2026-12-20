import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Check, ChevronDown, Download, FileJson, Image, LoaderCircle, Save, SaveAll } from 'lucide-react';
import { Menu } from './Controles';
import { arquivoEditavel, cancelou, nomeArquivo, salvarArquivo, type Arquivos } from './arquivos';
import { desenho } from './revisao';
import type { Quadro } from './tipos';

export function baixar(url: string, nome: string, extensao: string) {
  const link = document.createElement('a');
  link.download = nomeArquivo(nome) + extensao;
  link.href = url;
  link.click();
  if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function Downloads({ imagem, conteudo, nome, nodes, edges, animando, aoErro, arquivos, quadroId }: Pick<Quadro, 'nome' | 'nodes' | 'edges'> & {
  imagem: () => Promise<void>; conteudo: () => Quadro; animando: boolean; aoErro: (e: unknown) => void;
  arquivos: Arquivos; quadroId: string;
}) {
  const [ocupado, ocupar] = useState(false);
  const [mensagem, avisar] = useState<{ texto: string; download: boolean }>();
  const timer = useRef<number | undefined>(undefined);
  const emCurso = useRef(false);
  const arquivo = arquivos.get(quadroId);
  const mudou = useMemo(() => !!arquivo && (arquivo.nome !== (nome.trim() || 'Sem título') ||
    arquivo.desenho !== desenho({ nodes, edges })), [arquivo, nome, nodes, edges]);
  const salvo = arquivo && !mudou;
  const titulo = arquivo ? (mudou ? 'Salvar alterações em ' : 'Salvo em ') + arquivo.acesso.name : 'Salvar no computador';
  useEffect(() => () => clearTimeout(timer.current), []);

  function confirmar(texto: string, download = false) {
    avisar({ texto, download });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => avisar(undefined), 3600);
  }

  async function gravar(modo: 'salvar' | 'como' | 'baixar') {
    if (emCurso.current || animando) return;
    emCurso.current = true;
    ocupar(true);
    avisar(undefined);
    try {
      const q = conteudo();
      const gravado = modo === 'baixar' ? undefined : await salvarArquivo(q, modo === 'salvar' ? arquivo : undefined);
      if (gravado) {
        arquivos.set(q.id, gravado);
        confirmar('Salvo em ' + gravado.acesso.name);
      } else {
        baixar(URL.createObjectURL(arquivoEditavel(q)), q.nome, '.fluxos.json');
        confirmar('Download iniciado · ' + nomeArquivo(q.nome) + '.fluxos.json', true);
      }
    } catch (e) {
      if (!cancelou(e)) aoErro(e instanceof DOMException ?
        Error('Não foi possível gravar no computador. Tente Salvar como ou baixe o JSON editável.') : e);
    } finally { emCurso.current = false; ocupar(false); }
  }

  const atalho = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 's' || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (animando || ocupado || e.repeat) return;
    const campo = document.activeElement;
    if (campo instanceof HTMLElement && (campo.isContentEditable || campo.matches('.nome-quadro'))) {
      flushSync(() => campo.blur());
    }
    void gravar(e.shiftKey ? 'como' : 'salvar');
  });
  useEffect(() => {
    const teclas = (e: KeyboardEvent) => atalho(e);
    window.addEventListener('keydown', teclas, true);
    return () => window.removeEventListener('keydown', teclas, true);
  }, []);

  return <>
    <button className={'salvar-arquivo' + (mudou ? ' pendente' : '')} aria-label="Salvar no computador" aria-description={titulo} title={titulo + ' (⌘S / Ctrl+S)'}
      aria-keyshortcuts="Control+S Meta+S" disabled={ocupado || animando} onClick={() => void gravar('salvar')}>
      {ocupado ? <LoaderCircle className="girar" size={16}/> : salvo ? <Check size={16}/> : <Save size={16}/>}
      <span>{salvo ? 'Salvo' : 'Salvar'}</span>
    </button>
    <Menu classe="baixar" texto={animando ? 'Aguarde a construção para baixar' : 'Baixar'} desabilitado={ocupado || animando}
      botao={<><Download size={16}/><span>Baixar</span><ChevronDown size={14}/></>}>
      <button onClick={() => void gravar('como')}><SaveAll/><span>Salvar como…<small>Outra cópia editável</small></span></button>
      <button onClick={() => void gravar('baixar')}><FileJson/><span>JSON editável<small>Para reabrir no Rabiscaí</small></span></button>
      <button disabled={!nodes.length} onClick={() => {
        ocupar(true);
        imagem().catch(() => aoErro(Error('Não foi possível gerar a imagem. Baixe o JSON para guardar as edições.'))).finally(() => ocupar(false));
      }}><Image/><span>Imagem PNG<small>Para compartilhar</small></span></button>
    </Menu>
    {mensagem && (!mudou || mensagem.download) &&
      <div className="aviso-arquivo" role="status"><Check size={15}/><span>{mensagem.texto}</span></div>}
  </>;
}
