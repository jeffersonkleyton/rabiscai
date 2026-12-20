// Salvar e Abrir do Rabiscaí usam a File System Access API, que o WebKit não tem.
// Esta versão pede os painéis do macOS ao app e grava só nos arquivos que a pessoa escolheu.
(() => {
  if (location.origin !== 'http://127.0.0.1:4337' || window.showOpenFilePicker) return;
  const pedir = (acao, dados = {}) => window.webkit.messageHandlers.arquivos.postMessage({ acao, ...dados });
  const cancelado = () => new DOMException('A escolha foi cancelada.', 'AbortError');
  const paraBase64 = blob => new Promise((resolver, rejeitar) => {
    const leitor = new FileReader();
    leitor.onload = () => resolver(String(leitor.result).replace(/^data:[^,]*,/, ''));
    leitor.onerror = () => rejeitar(leitor.error);
    leitor.readAsDataURL(blob);
  });

  class Gravacao {
    #id; #partes = [];
    constructor(id) { this.#id = id; }
    async write(dados) {
      if (dados && dados.type === 'write') dados = dados.data;
      this.#partes.push(dados instanceof Blob ? dados : new Blob([dados]));
    }
    async close() { await pedir('gravar', { id: this.#id, base64: await paraBase64(new Blob(this.#partes)) }); }
    async abort() { this.#partes = []; }
  }

  class Arquivo {
    kind = 'file';
    #id;
    constructor(id, name) { this.#id = id; this.name = name; }
    async getFile() {
      const { base64, alterado } = await pedir('ler', { id: this.#id });
      const blob = await (await fetch('data:application/octet-stream;base64,' + base64)).blob();
      return new File([blob], this.name, { lastModified: alterado });
    }
    async createWritable() { return new Gravacao(this.#id); }
    async isSameEntry(outro) { return outro === this; }
  }

  const extensoes = opcoes => (opcoes?.types ?? []).flatMap(t => Object.values(t.accept ?? {}).flat())
    .map(e => String(e).replace(/^\./, ''));
  const escolher = async (acao, opcoes) => {
    const escolha = await pedir(acao, { extensoes: extensoes(opcoes), nome: opcoes?.suggestedName ?? '' });
    if (!escolha) throw cancelado();
    return new Arquivo(escolha.id, escolha.nome);
  };
  window.showOpenFilePicker = async opcoes => [await escolher('abrir', opcoes)];
  window.showSaveFilePicker = opcoes => escolher('salvar', opcoes);
})();
