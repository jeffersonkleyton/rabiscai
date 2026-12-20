import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, ShieldCheck, Unplug } from 'lucide-react';
import { api } from './api';
import { Dialogo, erroDe } from './Controles';
import type { Modo } from './lugares';

export function Privacidade({ fechar }: { fechar: () => void }) {
  return <Dialogo titulo="Seus dados no Rabiscaí" fechar={fechar}>
    <p><strong>Sem login</strong> · Os rascunhos ficam em uma sessão temporária na Cloudflare. A sessão expira após 12 horas de inatividade. Se perder o cookie do navegador, você também perde o acesso aos rascunhos. Baixe o JSON para reabrir depois.</p>
    <p><strong>Arquivos do computador</strong> · Abrir um documento cria um rascunho temporário na Cloudflare, mesmo com login. Use Salvar para atualizar o arquivo no computador ou baixar uma cópia. O rascunho só vai para a sua conta ou para o Drive se você escolher salvar.</p>
    <p><strong>Conta com e-mail e senha</strong> · O Rabiscaí guarda seu nome, seu e-mail e as datas do primeiro e do último acesso. A senha fica guardada só como hash, nunca como texto. O e-mail serve para entrar e para criar uma nova senha.</p>
    <p><strong>Ao entrar com Google</strong> · O Rabiscaí guarda seu identificador do Google, nome, e-mail verificado e as datas do primeiro e do último login. Esse cadastro permanece depois que você sai.</p>
    <p><strong>Seus desenhos</strong> · Com senha, o que você cria fica guardado na sua conta, na Cloudflare. Com Google, os novos itens vão para a pasta Fluxos do seu Drive, e o acesso se limita aos arquivos usados pelo aplicativo.</p>
    <p><strong>Ao sair</strong> · A conexão com o Drive e a chave MCP são encerradas. A conta e os itens guardados nela continuam. Os rascunhos ficam neste navegador até a sessão expirar.</p>
    <footer><button className="botao-primario" onClick={fechar}>Entendi</button></footer>
  </Dialogo>;
}

export function ConectarMcp({ modo, fechar }: { modo: Modo; fechar: () => void }) {
  const [token, definirToken] = useState('');
  const [expira, definirPrazo] = useState<number>();
  const [ocupado, ocupar] = useState(true);
  const [copiado, copiar] = useState(false);
  const [erro, avisar] = useState('');
  const [estado, informar] = useState('');
  useEffect(() => {
    let ativo = true;
    void api.sessao().then(s => { if (ativo) definirPrazo(s.mcpExpira); })
      .catch(e => { if (ativo) avisar(erroDe(e)); }).finally(() => { if (ativo) ocupar(false); });
    return () => { ativo = false; };
  }, []);
  useEffect(() => {
    if (!expira) return;
    const timer = window.setTimeout(() => {
      definirPrazo(undefined); definirToken(''); informar('A chave expirou.');
    }, Math.max(0, expira - Date.now()));
    return () => clearTimeout(timer);
  }, [expira]);
  const executar = async (revogar: boolean) => {
    if (ocupado) return;
    ocupar(true); avisar(''); copiar(false); informar('');
    try {
      if (revogar) {
        await api.revogarMcp();
        definirPrazo(undefined); definirToken(''); informar('Acesso revogado.');
      } else {
        const r = await api.conectarMcp();
        definirPrazo(r.expira); definirToken(r.token);
      }
    } catch (e) { avisar(erroDe(e)); }
    finally { ocupar(false); }
  };
  return <Dialogo titulo="Conectar MCP" fechar={() => { if (!ocupado) fechar(); }}>
    <div className="mcp-web">
      <p>Um agente com a chave pode ler e editar os itens e criar pastas nesta sessão, inclusive {modo.padrao === 'drive' ? 'no seu Drive' : 'na sua conta'}. O acesso dura uma hora ou até você sair.</p>
      <p>Use o conector do Rabiscaí com <code>FLUXOS_URL</code> definido como <code>{location.origin}</code> e guarde a chave em <code>FLUXOS_MCP_TOKEN</code>.</p>
      {expira && <p className="linha-ajuda"><ShieldCheck size={16}/>Chave ativa até {new Date(expira).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</p>}
      {token && <>
        <div className="chave-mcp">
          <input aria-label="Chave MCP" type="password" autoComplete="off" readOnly value={token} onFocus={e => e.currentTarget.select()}/>
          <button onClick={async () => {
            try { await navigator.clipboard.writeText(token); copiar(true); avisar(''); }
            catch { avisar('Selecione a chave e copie com o teclado.'); }
          }}>{copiado ? <Check size={15}/> : <Copy size={15}/>}{copiado ? 'Copiada' : 'Copiar chave'}</button>
        </div>
        <p>Copie antes de fechar. A chave só aparece uma vez. Evite colá-la em conversas.</p>
      </>}
      {!token && expira && <p>Gerar outra chave desconecta o agente anterior.</p>}
      {erro && <p role="alert">{erro}</p>}
      {estado && <p role="status">{estado}</p>}
      <footer>
        {expira && <button disabled={ocupado} onClick={() => void executar(true)}><Unplug size={15}/>Revogar</button>}
        {token ? <button className="botao-primario" onClick={fechar}>Concluir</button> :
          <button className="botao-primario" disabled={ocupado} onClick={() => void executar(false)}>
            <KeyRound size={15}/>{ocupado ? 'Aguarde…' : expira ? 'Gerar outra chave' : 'Gerar chave'}
          </button>}
      </footer>
    </div>
  </Dialogo>;
}
