import { BlockNoteSchema, createBlockSpec, createHeadingBlockSpec, defaultBlockSpecs } from '@blocknote/core';
import { RABISCO, TIPOS_BLOCO, type TipoBloco } from './blocos.ts';

export const configRabisco = {
  type: 'rabisco',
  propSchema: { tracos: { default: '[]' }, altura: { default: RABISCO.altura.padrao as number } },
  content: 'none',
} as const;

// Sem tela (Node, testes) o rabisco só precisa do formato. O editor troca a vista pela área de desenho (src/caneta/RabiscoBloco.tsx).
const rabisco = createBlockSpec(configRabisco, { render: () => ({ dom: document.createElement('div') }) });

type Padrao = Exclude<TipoBloco, 'rabisco'>;
const especificacoes = {
  ...Object.fromEntries(TIPOS_BLOCO.filter((t): t is Padrao => t !== 'rabisco').map((t) => [t, defaultBlockSpecs[t]])) as Pick<typeof defaultBlockSpecs, Padrao>,
  heading: createHeadingBlockSpec({ levels: [1, 2, 3], allowToggleHeadings: false }),
  rabisco: rabisco(),
};

export const esquemaDocumento = BlockNoteSchema.create({ blockSpecs: especificacoes });
