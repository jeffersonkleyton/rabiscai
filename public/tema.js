// Roda antes da primeira pintura para a página já abrir no tema certo. A regra é a de temaDe em src/tema.ts.
{
  let escolha = null;
  try { escolha = localStorage.getItem('rabiscai:tema'); } catch { /* navegação privada */ }
  const escuro = escolha === 'escuro' || (escolha !== 'claro' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = escuro ? 'dark' : 'light';
}
