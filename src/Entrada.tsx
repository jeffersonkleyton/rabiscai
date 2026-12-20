import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api, type Sessao } from './api';
import { EscolherTema, erroDe } from './Controles';
import { Simbolo } from './Icones';
import './entrada.css';

export type Etapa = 'entrar' | 'cadastrar' | 'esqueci' | 'enviado' | 'redefinir';
type Campo = 'nome' | 'email' | 'senha';

const ETAPAS: Record<Etapa, { titulo: string; texto?: string; campos: Campo[]; botao: string; google?: boolean }> = {
  entrar: { titulo: 'Entrar no Rabiscaí', campos: ['email', 'senha'], botao: 'Entrar', google: true },
  cadastrar: { titulo: 'Criar sua conta', campos: ['nome', 'email', 'senha'], botao: 'Criar conta', google: true },
  esqueci: { titulo: 'Esqueceu a senha?', texto: 'Vamos enviar um link para você criar uma nova senha.', campos: ['email'], botao: 'Enviar link' },
  enviado: {
    titulo: 'Confira seu e-mail', campos: [], botao: 'Voltar para entrar',
    texto: 'Se houver uma conta com este e-mail, você vai receber um link para criar uma nova senha. Ele vale por 1 hora.',
  },
  redefinir: { titulo: 'Crie uma nova senha', campos: ['senha'], botao: 'Salvar nova senha' },
};

type Props = {
  etapa: Etapa;
  /** O token do link de redefinição, já tirado do endereço. */
  token: string | null;
  google: boolean;
  aviso: string;
  aoEntrar: (s: Sessao) => void;
  entrarGoogle: () => void;
  semConta: () => void;
  privacidade: () => void;
};

export function Entrada({ token, google, aviso, aoEntrar, entrarGoogle, semConta, privacidade, ...inicial }: Props) {
  const [etapa, mudar] = useState(inicial.etapa);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [visivel, mostrar] = useState(false);
  const [erro, avisar] = useState(aviso);
  const [ocupado, ocupar] = useState(false);
  const [destino, definirDestino] = useState('');
  const formulario = useRef<HTMLFormElement>(null);
  const id = useId();
  const { titulo, texto, campos, botao } = ETAPAS[etapa];

  useEffect(() => {
    formulario.current?.querySelector<HTMLElement>('input, .botao-primario')?.focus();
  }, [etapa]);

  useEffect(() => {
    if (etapa !== 'redefinir' || !token) return;
    let valido = true;
    api.contaDoLink(token).then(c => { if (valido) definirDestino(c.email); }, falha => { if (valido) avisar(erroDe(falha)); });
    return () => { valido = false; };
  }, [etapa, token]);

  const ir = (proxima: Etapa) => { mudar(proxima); avisar(''); setSenha(''); mostrar(false); };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    if (etapa === 'enviado') return ir('entrar');
    ocupar(true);
    avisar('');
    try {
      if (etapa === 'esqueci') {
        await api.esqueci(email);
        ir('enviado');
      } else aoEntrar(etapa === 'entrar' ? await api.entrarComSenha({ email, senha })
        : etapa === 'cadastrar' ? await api.cadastrar({ nome, email, senha })
        : await api.redefinir(token ?? '', senha));
    } catch (falha) { avisar(erroDe(falha)); }
    finally { ocupar(false); }
  };

  const nova = etapa !== 'entrar';
  return <div className="entrada" role="dialog" aria-modal="true" aria-labelledby="entrada-titulo">
    <div className="entrada-cartao">
      <div className="entrada-marca"><Simbolo/><span>Rabiscaí</span></div>
      <h1 id="entrada-titulo">{titulo}</h1>
      {texto && <p className="entrada-texto">{texto}</p>}
      {etapa === 'redefinir' && destino && <p className="entrada-texto">para <strong>{destino}</strong></p>}
      {google && ETAPAS[etapa].google && <>
        <button type="button" className="google" disabled={ocupado} onClick={entrarGoogle}>
          <img src="/google.svg" width="17" height="17" alt=""/>Entrar com Google
        </button>
        <div className="divisor-ou"><span>ou</span></div>
      </>}
      <form ref={formulario} onSubmit={enviar}>
        {campos.includes('nome') && <label>Nome
          <input type="text" name="name" autoComplete="name" required maxLength={100} value={nome} onChange={e => setNome(e.target.value)}/>
        </label>}
        {campos.includes('email') && <label>E-mail
          <input type="email" name="email" autoComplete="email" required maxLength={320} value={email} onChange={e => setEmail(e.target.value)}/>
        </label>}
        {campos.includes('senha') && <div className="campo">
          <label htmlFor={id}>{etapa === 'redefinir' ? 'Nova senha' : 'Senha'}</label>
          <span className="campo-senha">
            <input id={id} type={visivel ? 'text' : 'password'} name="password" autoComplete={nova ? 'new-password' : 'current-password'}
              required minLength={nova ? 8 : undefined} maxLength={128} aria-describedby={nova ? id + '-dica' : undefined}
              value={senha} onChange={e => setSenha(e.target.value)}/>
            <button type="button" className="botao-icone" aria-label={visivel ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={visivel}
              onClick={() => mostrar(v => !v)}>{visivel ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
          </span>
          {nova && <small id={id + '-dica'}>Use pelo menos 8 caracteres.</small>}
        </div>}
        {etapa === 'entrar' && <button type="button" className="entrada-link esqueci" onClick={() => ir('esqueci')}>Esqueci minha senha</button>}
        {erro && <p className="entrada-erro" role="alert">{erro}</p>}
        <button type="submit" className="botao-primario" disabled={ocupado}>{ocupado ? 'Aguarde…' : botao}</button>
      </form>
      {etapa === 'entrar' && <button type="button" className="entrada-secundario" onClick={() => ir('cadastrar')}>Criar conta</button>}
      {etapa === 'cadastrar' && <button type="button" className="entrada-secundario" onClick={() => ir('entrar')}>Já tenho conta</button>}
      {etapa === 'esqueci' && <button type="button" className="entrada-secundario" onClick={() => ir('entrar')}>Voltar</button>}
      {etapa === 'redefinir' && <button type="button" className="entrada-secundario" onClick={() => ir('esqueci')}>Pedir outro link</button>}
    </div>
    <div className="entrada-rodape">
      <button type="button" className="entrada-link" onClick={semConta}>Usar sem conta</button>
      <span aria-hidden="true">·</span>
      <button type="button" className="entrada-link" onClick={privacidade}>Como usamos seus dados</button>
      <EscolherTema/>
    </div>
  </div>;
}
