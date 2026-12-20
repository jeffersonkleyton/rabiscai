import { arquivoDoIcone, type Lote, type Desenho } from './desenho.ts';

const carregados = new Map<string, Lote>();
const emCurso = new Map<string, Promise<Lote>>();

export function desenhoLocal(id: string): Desenho | undefined {
  return carregados.get(arquivoDoIcone(id))?.[id];
}

export async function carregarIcone(id: string): Promise<Desenho> {
  const arq = arquivoDoIcone(id);
  let lote = carregados.get(arq);
  if (!lote) {
    let pedido = emCurso.get(arq);
    if (!pedido) {
      pedido = fetch('/icones/' + arq).then(async resposta => {
        if (!resposta.ok) throw Error('Ícones indisponíveis.');
        const dados: Lote = await resposta.json();
        carregados.set(arq, dados);
        return dados;
      }).finally(() => emCurso.delete(arq));
      emCurso.set(arq, pedido);
    }
    lote = await pedido;
  }
  if (!Object.hasOwn(lote, id) || !lote[id]?.length) throw Error('Ícone não encontrado.');
  return lote[id];
}

export async function prepararIcones(nos: { data: { icone?: string } }[]) {
  const ids = new Set(nos.map(n => n.data.icone).filter((id): id is string => !!id));
  await Promise.all([...ids].map(carregarIcone));
}
