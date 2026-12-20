import { BlockNoteSchema, createHeadingBlockSpec, defaultBlockSpecs } from '@blocknote/core';
import { TIPOS_BLOCO } from './blocos.ts';

// O editor só conhece os blocos que o servidor aceita. Um bloco próprio (como um rabisco) entra aqui com a sua especificação.
const proprios: Partial<Record<string, (typeof defaultBlockSpecs)[keyof typeof defaultBlockSpecs]>> = {
  heading: createHeadingBlockSpec({ levels: [1, 2, 3], allowToggleHeadings: false }),
};

export const esquemaDocumento = BlockNoteSchema.create({
  blockSpecs: Object.fromEntries(TIPOS_BLOCO.map((t) => [t, proprios[t] ?? defaultBlockSpecs[t]])) as Pick<typeof defaultBlockSpecs, (typeof TIPOS_BLOCO)[number]>,
});
