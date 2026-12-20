import { useState, type FormEvent } from 'react';
import { Cloud, FolderOpen, LockKeyhole } from 'lucide-react';
import { api, type Sessao } from './api';
import type { Acao } from './Biblioteca';
import { Dialogo, erroDe, lerArquivo } from './Controles';
import type { Biblioteca, Quadro } from './tipos';

type Props = {
  acao: Acao;
  sessao: Sessao;
  biblioteca: Biblioteca;
  fechar: () => void;
  salvarAntes: () => Promise<boolean>;
  concluir: (q?: Quadro, removido?: string) => Promise<void>;
  entrar: (configurado?: boolean) => void;
};

export function Acoes({ acao, sessao, biblioteca, fechar, salvarAntes, concluir, entrar }: Props) {
  const { tipo } = acao;
  const q = 'quadro' in acao ? acao.quadro : undefined;
  const pasta = 'pasta' in acao ? acao.pasta : undefined;
  const drive = tipo === 'drive' || q?.armazenamento === 'drive';
  const [nome, setNome] = useState(pasta?.nome ?? '');
  const [destino, mover] = useState(tipo === 'mover' ? q?.pastaId ?? '' : '');
  const [erro, avisar] = useState('');
  const [enviando, enviar] = useState(false);
  const [arquivo, selecionar] = useState<File>();
  const titulos = {
    apagar: q?.armazenamento === 'temporario' ? 'Descartar rascunho?' : 'Mover para a lixeira?',
    excluirPasta: 'Remover pasta?', mover: 'Mover para pasta', drive: 'Salvar no Google Drive',
    pasta: pasta ? 'Renomear pasta' : 'Nova pasta', sair: 'Sair do Google?', configurar: 'Conectar o Google Drive',
  };
  const rotulos = {
    apagar: q?.armazenamento === 'temporario' ? 'Descartar' : 'Mover para a lixeira',
    excluirPasta: 'Remover', mover: 'Mover', drive: 'Salvar no Drive',
    pasta: pasta ? 'Renomear' : 'Criar pasta', sair: 'Sair da conta', configurar: 'Configurar e entrar',
  };
  const confirmar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    enviar(true);
    avisar('');
    try {
      if (tipo === 'configurar') {
        if (!arquivo) throw Error('Selecione o JSON do cliente do Google.');
        await api.configurar(await lerArquivo(arquivo, 65536));
        fechar();
        entrar(true);
        return;
      }
      if (tipo === 'pasta') await api.salvarPasta(nome, pasta);
      if (tipo === 'excluirPasta') await api.excluirPasta(pasta!.id);
      if (tipo === 'apagar') {
        await api.apagar(q!.id);
        await concluir(undefined, q!.id);
        return;
      }
      if (tipo === 'mover' || tipo === 'drive' || tipo === 'sair') {
        if (!await salvarAntes()) throw Error('O fluxo atual ainda tem mudanças pendentes. Baixe uma cópia antes de continuar.');
        if (tipo === 'sair') {
          await api.sair();
          if (sessao.web) { history.replaceState(null, '', '/'); location.reload(); return; }
        } else {
          await concluir(await api.mover(q!.id, tipo === 'drive' ? 'drive' : undefined, destino || undefined));
          return;
        }
      }
      await concluir();
    } catch (erro) { avisar(erroDe(erro)); }
    finally { enviar(false); }
  };
  return <Dialogo titulo={titulos[tipo]} fechar={() => { if (!enviando) fechar(); }}>
    <form onSubmit={confirmar}>
      {tipo === 'pasta' && <>
        <label>Nome da pasta<input required type="text" maxLength={80} placeholder="Ex. Produto" value={nome} onChange={e => setNome(e.target.value)}/></label>
        <p>{(pasta ? pasta.armazenamento === 'drive' : sessao.conta) ? 'No Google Drive, dentro de Fluxos.' : 'Esta pasta é temporária, como os rascunhos.'}</p>
      </>}
      {(tipo === 'mover' || tipo === 'drive') && <>
        <p>{q?.nome}</p>
        <label>Destino<select value={destino} onChange={e => mover(e.target.value)}>
          <option value="">{drive ? 'Meu Drive / Fluxos' : 'Temporários'}</option>
          {biblioteca.pastas.filter(p => p.armazenamento === (drive ? 'drive' : 'temporario')).map(p =>
            <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select></label>
        {tipo === 'drive' && <p className="linha-ajuda"><Cloud size={16}/>Depois de salvar, as próximas edições vão direto para este arquivo no Drive.</p>}
      </>}
      {tipo === 'apagar' && <p>“{q!.nome}” {q?.armazenamento === 'drive' ? 'vai para a lixeira do Google Drive.' :
        q?.armazenamento === 'local' ? 'vai para a lixeira local do Rabiscaí.' : 'será descartado. Você não poderá recuperar as alterações temporárias.'}</p>}
      {tipo === 'excluirPasta' && <p>Você só pode remover “{pasta!.nome}” se ela estiver vazia.
        {pasta?.armazenamento === 'drive' && ' A pasta vai para a lixeira do Drive. Verifique se você não adicionou outros arquivos diretamente pelo Google Drive.'}</p>}
      {tipo === 'sair' && <p>Os arquivos continuam em Fluxos no seu Drive. Os rascunhos temporários permanecem nesta sessão do navegador.{sessao.web && ' A chave MCP será revogada. Seu cadastro continua salvo.'}</p>}
      {tipo === 'configurar' && <>
        <p>Para entrar pela primeira vez neste Mac, configure um cliente OAuth próprio do Rabiscaí.</p>
        <label className="escolher-arquivo"><FolderOpen size={18}/>{arquivo?.name ?? 'Selecionar JSON de cliente OAuth'}
          <input type="file" accept=".json,application/json" required onChange={e => selecionar(e.target.files?.[0])}/>
        </label>
        <p className="linha-ajuda"><LockKeyhole size={16}/>A configuração fica neste Mac. O Rabiscaí só pede acesso aos arquivos que você usa com ele.</p>
      </>}
      {erro && <p role="alert">{erro}</p>}
      <footer><button type="button" disabled={enviando} onClick={fechar}>Cancelar</button>
        <button type="submit" disabled={enviando || (tipo === 'pasta' && !nome.trim()) || (tipo === 'configurar' && !arquivo)}
          className={'botao-primario' + (['excluirPasta', 'apagar'].includes(tipo) ? ' destruir' : '')}>{enviando ? 'Aguarde…' : rotulos[tipo]}</button>
      </footer>
    </form>
  </Dialogo>;
}
