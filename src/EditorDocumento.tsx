import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { BlockNoteView } from '@blocknote/ariakit';
import '@blocknote/ariakit/style.css';
import './documento.css';
import { insertOrUpdateBlockForSlashMenu, type PartialBlock } from '@blocknote/core';
import { pt } from '@blocknote/core/locales';
import { SuggestionMenuController, getDefaultReactSlashMenuItems, useCreateBlockNote, type DefaultReactSuggestionItem } from '@blocknote/react';
import { Cloud, FileText, PenLine, Printer } from 'lucide-react';
import { api } from './api';
import { RABISCO, lerRabisco, linkSeguro, sanear } from './blocos';
import { rabiscoEmPng } from './caneta/png';
import { esquemaEditor } from './caneta/RabiscoBloco';
import { Downloads, baixar } from './Downloads';
import type { ControleEditor } from './Editor';
import { CLIENTE, assinar } from './eventos';
import { IconeDesfazer, IconeRefazer } from './Icones';
import type { Arquivos } from './arquivos';
import { markdownDoDocumento } from './markdown';
import { canonico, desenho } from './revisao';
import { Situacao } from './Situacao';
import { useTema } from './tema';
import type { Bloco, Quadro, QuadroResumo } from './tipos';
import { useSalvamento } from './useSalvamento';

type Props = {
  quadro: Quadro;
  ref?: Ref<ControleEditor>;
  arquivos: Arquivos;
  resumo: QuadroResumo;
  onSalvo: (resumo: QuadroResumo) => void;
  aoErro: (e: unknown) => void;
  /** Botão para guardar de vez um rascunho. Ausente quando o item já está num lugar permanente. */
  guardar?: { botao: string; acao: () => void };
  recarregar: () => void;
  pegarComeco: (quadroId: string) => boolean;
};

const serializar = (blocos: Bloco[]) => JSON.stringify({ tipo: 'doc', nodes: [], edges: [], blocos: sanear(blocos) });
const limpar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');

// Os comandos da barra "/" na ordem em que aparecem. O que não está aqui (vídeo, emoji, títulos 4 a 6) fica de fora.
const COMANDOS: Record<string, { title: string; subtext: string; group: string; aliases: string[] }> = {
  paragraph: { title: 'Texto', subtext: 'Parágrafo comum', group: 'Básico', aliases: ['paragrafo', 'texto', 'p'] },
  heading: { title: 'Título 1', subtext: 'Título de seção', group: 'Básico', aliases: ['titulo', 'h1', 'cabecalho'] },
  heading_2: { title: 'Título 2', subtext: 'Subtítulo', group: 'Básico', aliases: ['titulo', 'subtitulo', 'h2'] },
  heading_3: { title: 'Título 3', subtext: 'Título menor', group: 'Básico', aliases: ['titulo', 'subtitulo', 'h3'] },
  quote: { title: 'Citação', subtext: 'Trecho em destaque', group: 'Básico', aliases: ['citacao', 'aspas', 'quote'] },
  bullet_list: { title: 'Lista', subtext: 'Itens com marcador', group: 'Listas', aliases: ['lista', 'marcador', 'topicos', 'ul'] },
  numbered_list: { title: 'Lista numerada', subtext: 'Itens em ordem', group: 'Listas', aliases: ['lista', 'numerada', 'ordem', 'ol'] },
  check_list: { title: 'Tarefas', subtext: 'Itens para marcar como feitos', group: 'Listas', aliases: ['tarefa', 'lista', 'checklist', 'todo', 'caixa'] },
  toggle_list: { title: 'Lista recolhível', subtext: 'Esconde os itens de dentro', group: 'Listas', aliases: ['lista', 'recolher', 'expandir', 'toggle'] },
  table: { title: 'Tabela', subtext: 'Linhas e colunas', group: 'Inserir', aliases: ['tabela', 'grade', 'planilha'] },
  image: { title: 'Imagem', subtext: 'Do computador ou de um link', group: 'Inserir', aliases: ['imagem', 'foto', 'figura', 'img'] },
  code_block: { title: 'Código', subtext: 'Bloco de código', group: 'Inserir', aliases: ['codigo', 'code', 'programa'] },
  divider: { title: 'Divisor', subtext: 'Linha entre seções', group: 'Inserir', aliases: ['divisor', 'linha', 'separador', 'hr'] },
  rabisco: { title: 'Rabisco', subtext: 'Espaço para desenhar à mão', group: 'Inserir', aliases: ['desenho', 'rabiscar', 'caneta', 'esboço', 'esboco'] },
};
const ORDEM = Object.keys(COMANDOS);

const dicionario = {
  ...pt,
  placeholders: { ...pt.placeholders, default: 'Escreva ou digite / para escolher um bloco', heading: 'Título', emptyDocument: 'Escreva ou digite / para escolher um bloco' },
  file_blocks: { ...pt.file_blocks, add_button_text: { ...pt.file_blocks.add_button_text, image: 'Adicionar imagem' } },
  file_panel: {
    ...pt.file_panel,
    upload: { ...pt.file_panel.upload, title: 'Do computador', file_placeholder: { ...pt.file_panel.upload.file_placeholder, image: 'Escolher imagem' },
      upload_error: 'Não foi possível usar a imagem. Tente uma menor.' },
    embed: { ...pt.file_panel.embed, title: 'Link', embed_button: { ...pt.file_panel.embed.embed_button, image: 'Usar imagem' },
      url_placeholder: 'Cole o link da imagem (https)' },
  },
};

// No Markdown baixado, o rabisco vai como imagem PNG embutida.
const rabiscoComoImagem = (b: Bloco) => {
  const tracos = lerRabisco(String(b.props?.tracos ?? '[]'));
  const altura = Number(b.props?.altura) || RABISCO.altura.padrao;
  return typeof tracos === 'string' ? '' : '![Rabisco](' + rabiscoEmPng(tracos, altura) + ')';
};

const LADO = 1600;
const MAXIMO = 900_000;
const lerComoDados = (arquivo: File) => new Promise<string>((ok, falha) => {
  const leitor = new FileReader();
  leitor.onload = () => ok(String(leitor.result));
  leitor.onerror = () => falha(leitor.error);
  leitor.readAsDataURL(arquivo);
});

// Imagens entram no próprio documento: ele precisa abrir igual no Drive, no arquivo baixado e em outra tela.
async function imagemEmDados(arquivo: File) {
  if (!/^image\/(?:png|jpeg|gif|webp)$/.test(arquivo.type)) throw Error('O documento aceita imagens PNG, JPEG, GIF ou WebP.');
  if (arquivo.size <= MAXIMO * 0.7) return lerComoDados(arquivo);
  if (arquivo.size > 40_000_000) throw Error('Esta imagem passa de 40 MB. Escolha uma menor.');
  const bitmap = await createImageBitmap(arquivo);
  try {
    for (const [lado, qualidade] of [[LADO, 0.85], [1200, 0.75], [900, 0.68]]) {
      const escala = Math.min(1, lado / Math.max(bitmap.width, bitmap.height));
      const tela = document.createElement('canvas');
      tela.width = Math.round(bitmap.width * escala);
      tela.height = Math.round(bitmap.height * escala);
      tela.getContext('2d')!.drawImage(bitmap, 0, 0, tela.width, tela.height);
      let url = tela.toDataURL('image/webp', qualidade);
      if (!url.startsWith('data:image/webp')) url = tela.toDataURL('image/jpeg', qualidade);
      if (url.length <= MAXIMO) return url;
    }
  } finally { bitmap.close(); }
  throw Error('Mesmo reduzida, a imagem ficou grande demais para o documento. Recorte ou use uma menor.');
}

export function EditorDocumento({ quadro, ref, arquivos, guardar, resumo, onSalvo, aoErro, recarregar, pegarComeco }: Props) {
  const [nome, setNome] = useState(quadro.nome);
  const [blocos, setBlocos] = useState<Bloco[]>(quadro.blocos ?? []);
  const titulo = useRef<HTMLTextAreaElement>(null);
  // O ProseMirror redesenha os blocos e apagaria uma classe posta à mão; a regra de estilo sobrevive.
  const [acesos, acender] = useState<string[]>([]);
  const { tema } = useTema();
  const apagar = useRef<ReturnType<typeof setTimeout>>(undefined);
  const parado = useRef(false);
  const montado = useRef(true);
  const serial = useMemo(() => serializar(blocos), [blocos]);
  const { salvar, pendente, receber, conflito, erro, documentoAtual, gravando } = useSalvamento(quadro, { serial, nome }, parado, undefined, onSalvo);
  useImperativeHandle(ref, () => ({ salvar }), [salvar]);

  const editor = useCreateBlockNote({
    schema: esquemaEditor,
    initialContent: quadro.blocos?.length ? quadro.blocos as PartialBlock<typeof esquemaEditor.blockSchema>[] : undefined,
    dictionary: dicionario,
    links: { isValidLink: linkSeguro },
    tables: { headers: true },
    uploadFile: async (arquivo) => {
      try { return await imagemEmDados(arquivo); } catch (e) { aoErro(e); throw e; }
    },
  }, []);

  const comandos = useMemo(() => {
    const padrao = getDefaultReactSlashMenuItems(editor) as (DefaultReactSuggestionItem & { key: string })[];
    const rabisco = { key: 'rabisco', icon: <PenLine size={18}/>, title: '', onItemClick: () => { insertOrUpdateBlockForSlashMenu(editor, { type: 'rabisco' }); } };
    return [...padrao, rabisco].filter(i => COMANDOS[i.key]).map(i => ({ ...i, ...COMANDOS[i.key] }))
      .sort((a, b) => ORDEM.indexOf(a.key) - ORDEM.indexOf(b.key));
  }, [editor]);
  const filtrar = useCallback(async (busca: string) => {
    const termo = limpar(busca.trim());
    return comandos.filter(i => [i.title, ...i.aliases].some(a => limpar(a).includes(termo)));
  }, [comandos]);

  useEffect(() => {
    montado.current = true;
    if (pegarComeco(quadro.id)) titulo.current?.select();
    return () => { montado.current = false; clearTimeout(apagar.current); };
  }, [quadro.id, pegarComeco]);

  // Outra tela ou um agente salvou: troca o conteúdo e acende por um instante os blocos que mudaram.
  // Com edição local ainda não salva, vale o mesmo aviso de conflito dos quadros de desenho.
  useEffect(() => {
    let fila = Promise.resolve();
    return assinar(ev => {
      if (!(ev.tipo === 'reconectado' || (ev.tipo === 'salvo' && ev.quadroId === quadro.id && ev.origem !== CLIENTE))) return;
      fila = fila.then(async () => {
        if (pendente()) { conflito(); return; }
        const q = await api.abrir(quadro.id);
        if (!montado.current) return;
        if (pendente()) { conflito(); return; }
        const antes = new Map(editor.document.map(b => [b.id, canonico(b)]));
        const novos = q.blocos?.length ? q.blocos : [{ type: 'paragraph' }];
        editor.transact(tr => {
          tr.setMeta('addToHistory', false);
          editor.replaceBlocks(editor.document, novos as PartialBlock<typeof esquemaEditor.blockSchema>[]);
        });
        const agora = editor.document as Bloco[];
        receber(serializar(agora), q.nome, q.versao);
        setBlocos(agora);
        setNome(q.nome);
        acender(agora.filter(b => antes.get(b.id!) !== canonico(b)).map(b => b.id!));
        clearTimeout(apagar.current);
        apagar.current = setTimeout(() => acender([]), 1600);
      }).catch(aoErro);
    });
  }, [quadro.id, editor, pendente, conflito, receber, aoErro]);

  const irParaTexto = () => {
    const primeiro = editor.document[0];
    if (primeiro) editor.setTextCursorPosition(primeiro, 'start');
    editor.focus();
  };

  return <div className="documento">
    <header className="cabecalho cabecalho-doc">
      <div className="identidade">
        <Situacao erro={!!erro} salvando={gravando || pendente()} armazenamento={resumo.armazenamento}/>
      </div>
      <div className="acoes">
        <button title="Desfazer (⌘Z)" aria-label="Desfazer" onClick={() => { editor.undo(); editor.focus(); }}><IconeDesfazer/></button>
        <button title="Refazer (⌘⇧Z)" aria-label="Refazer" onClick={() => { editor.redo(); editor.focus(); }}><IconeRefazer/></button>
        <span className="divisor"/>
        {guardar && <button className="nuvem" title={guardar.botao} aria-label={guardar.botao}
          onClick={guardar.acao}><Cloud size={17}/><span>{guardar.botao}</span></button>}
        <Downloads arquivos={arquivos} quadroId={quadro.id} conteudo={documentoAtual} nome={nome} marca={() => desenho({ nodes: [], edges: [], blocos: sanear(blocos) })}
          animando={false} aoErro={aoErro} extras={[{
            icone: FileText, texto: 'Markdown (.md)', dica: 'Texto para outros editores',
            erro: 'Não foi possível gerar o Markdown. Baixe o JSON para guardar as edições.',
            acao: () => baixar(URL.createObjectURL(new Blob([markdownDoDocumento(nome.trim() || 'Sem título', sanear(editor.document as Bloco[]), rabiscoComoImagem)],
              { type: 'text/markdown;charset=utf-8' })), nome, '.md'),
          }, {
            icone: Printer, texto: 'Imprimir ou PDF', dica: 'Pela janela de impressão',
            erro: 'Não foi possível abrir a impressão.', acao: () => print(),
          }]}/>
      </div>
    </header>
    {erro && <div className="erro-salvar erro-doc">
      <div role="alert">{erro}</div>
      <button onClick={() => void salvar()}>Tentar de novo</button>
      <button onClick={() => { if (confirm('Reabrir a última versão salva? As mudanças pendentes serão descartadas.')) recarregar(); }}>Reabrir</button>
    </div>}
    {acesos.length > 0 && <style data-mudou>{acesos.map(id => `.documento .bn-block-outer[data-id="${CSS.escape(id)}"]`).join(',') +
      '{background:var(--quadro-amarelo-fundo, #fff5d4);transition:none}'}</style>}
    <div className="documento-rolagem">
      <article className="pagina" onPasteCapture={e => {
        const arquivos = [...e.clipboardData.files];
        if (arquivos.some(a => !a.type.startsWith('image/'))) {
          e.preventDefault();
          e.stopPropagation();
          aoErro(Error('No documento, cole só imagens.'));
        }
      }}>
        <textarea ref={titulo} className="titulo-doc" aria-label="Nome do documento" maxLength={180} rows={1}
          value={nome} placeholder="Sem título" spellCheck={false}
          onChange={e => setNome(e.target.value.replace(/\n/g, ' '))}
          onBlur={() => setNome(n => n.trim() || 'Sem título')}
          onKeyDown={e => {
            const fim = e.currentTarget.selectionStart === e.currentTarget.value.length;
            if (e.key === 'Enter' || (e.key === 'ArrowDown' && fim)) { e.preventDefault(); irParaTexto(); }
          }}/>
        <BlockNoteView editor={editor} theme={tema} slashMenu={false} emojiPicker={false} onChange={() => setBlocos(editor.document as Bloco[])}>
          <SuggestionMenuController triggerCharacter="/" getItems={filtrar}/>
        </BlockNoteView>
      </article>
    </div>
  </div>;
}
