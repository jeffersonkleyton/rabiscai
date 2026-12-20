import { SELECIONADA, SETA } from './modos.ts';
import { TINTA_PADRAO } from './rabisco.ts';
import { CORES, type CorId } from './tipos.ts';

// O quadro guarda e exporta as cores claras. Na tela, cada uma passa por uma variável de src/tema.css,
// que o tema escuro preenche; no claro a variável fica vazia e vale a própria cor.
export const VARIAVEIS_QUADRO = new Map<string, string>([
  ...(Object.keys(CORES) as CorId[]).flatMap((id) =>
    (['fundo', 'borda', 'texto'] as const).map((papel): [string, string] => [CORES[id][papel], `--quadro-${id}-${papel}`])),
  [TINTA_PADRAO, '--quadro-contorno'],
  [SETA, '--quadro-seta'],
  [SELECIONADA, '--quadro-selecionada'],
]);

/** A cor como a tela deve pintar no tema atual. Cores fora da paleta passam sem mudança. */
export function corNaTela(cor: string) {
  const variavel = VARIAVEIS_QUADRO.get(cor);
  return variavel ? `var(${variavel}, ${cor})` : cor;
}
