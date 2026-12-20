import { apelidos } from './apelidos.ts';
import { todos } from './indice.ts';
import { principais } from './lotes.ts';
import { colecaoDe, nomeBasico } from './desenho.ts';

// Traduções e termos usados em diagramas. Os termos à direita são pesquisáveis em qualquer coleção.
const termos: Record<string, string> = {
  people: 'Pessoas|peaple pessoa grupo time equipe clientes colaboradores usuarios membros comunidade team humans',
  swarm: 'Enxame de agentes|enxame agentes swarm multiagente multi agentes ia ai bots grupo de agentes cluster rede distribuida orquestracao docker swarm',
  computers: 'Computadores em rede|computadores computadores conectados maquinas computadores em rede cluster desktops pcs hardware',
  user: 'Usuário|pessoa pessoas peaple people usuario cliente membro perfil cadastro login colaborador funcionario operador humano responsavel pessoa fisica avatar',
  users: 'Equipe|pessoas people peaple usuarios equipe time team membros grupo comunidade clientes colaboradores',
  account: 'Conta|pessoas people conta usuario cliente perfil grupos equipe time cadastro',
  contact: 'Contato|pessoa contatos agenda cliente lead crm',
  baby: 'Bebê|crianca filho familia', family: 'Família|pessoas familiares', man: 'Homem|pessoa', woman: 'Mulher|pessoa',
  fingerprint: 'Biometria|digital autenticacao acesso', id: 'Identificação|identidade documento cracha',
  bot: 'Robô|robo robos ia ai bot agente agentes assistente chat inteligente automacao chatbot artificial automato swarm',
  robot: 'Robô|robo robos ia ai agentes assistente virtual chatbot automacao inteligencia artificial',
  brain: 'Cérebro|mente pensamento inteligencia artificial ia ai neural machine learning aprendizado modelo llm agentes',
  sparkles: 'Inteligência artificial|brilho magia ia ai assistente gerar geracao',
  spark: 'Faísca|ia ai brilho', network: 'Rede|rede redes tecnologia enxame swarm nos computadores arquitetura cluster infraestrutura conexao internet',
  workflow: 'Fluxo|fluxograma etapas processo automacao pipeline orquestracao fluxo de trabalho',
  webhook: 'Webhook|gancho integracao evento automacao api', api: 'API|integracao servico endpoint requisicao interface',
  computer: 'Computador|computador computadores computers pc desktop maquina hardware tecnologia dispositivo',
  desktop: 'Computador de mesa|pc computador computadores computers desktop estacao trabalho',
  monitor: 'Monitor|computador computadores computers tela pc desktop maquina display sistema',
  laptop: 'Notebook|computador computadores computers notebook portatil maquina pc',
  smartphone: 'Celular|telefone dispositivo movel mobile aplicativo app iphone android',
  cellphone: 'Celular|telefone mobile smartphone aplicativo app', tablet: 'Tablet|dispositivo movel',
  cpu: 'Processador|chip processador hardware maquina servidor ia computacao',
  circuit: 'Circuito|hardware placa eletronica chip', memory: 'Memória|ram computador',
  printer: 'Impressora|imprimir impressao', keyboard: 'Teclado|digitacao computador', mouse: 'Mouse|clique computador',
  server: 'Servidor|servidor servidores tecnologia internet hospedagem infraestrutura infraestrutura de rede api servidor nuvem backend cluster',
  database: 'Banco de dados|banco bancos dados armazenamento sql mongodb db base de dados tabela storage',
  cloud: 'Nuvem|nuvem servidor servicos cloud hospedagem infraestrutura armazenamento',
  hard: 'Disco|disco rigido hd armazenamento', drive: 'Drive|disco armazenamento',
  globe: 'Internet|mundo planeta web navegador site internet global rede', world: 'Mundo|mundo planeta web internet global rede',
  router: 'Roteador|rede internet wifi', wifi: 'Wi-Fi|rede internet sem fio conexao', cable: 'Cabo|conectar rede',
  code: 'Código|codigo dev programador desenvolvedor tecnologia programacao desenvolvimento software programa frontend backend api',
  terminal: 'Terminal|console comando cli script programacao', git: 'Git|codigo versao repositorio branch desenvolvimento',
  boxes: 'Contêineres|containers microsservicos caixas cluster swarm modulos pacotes componentes docker',
  container: 'Contêiner|container conteiner docker swarm cluster carga', docker: 'Docker|docker swarm containers conteiner',
  kubernetes: 'Kubernetes|k8s cluster orquestracao swarm conteiner', layers: 'Camadas|camadas pilha arquitetura',
  cog: 'Engrenagem|configuracoes ajustes automacao engrenagem processo', settings: 'Configurações|configuracoes ajustes preferencias engrenagem',
  zap: 'Raio|energia eletricidade gatilho disparo velocidade automacao', plug: 'Conector|tomada integracao energia conexao',
  mail: 'E-mail|email e mail correio carta mensagem enviar convite notificacao caixa entrada',
  email: 'E-mail|e mail correio carta mensagem enviar convite notificacao',
  envelope: 'Envelope|email carta correio mensagem', inbox: 'Caixa de entrada|email mensagens receber entrada',
  chat: 'Conversa|chat conversa dialogo atendimento mensagens bate papo',
  message: 'Mensagem|mensagens conversa chat mensagem dialogo comunicacao suporte comentario sms',
  messages: 'Mensagens|mensagens conversa chat dialogo comunicacao suporte comentarios',
  phone: 'Telefone|telefone chamada ligacao contato celular atendimento ligar',
  send: 'Enviar|mandar enviar mensagem envio aviao papel disparar', bell: 'Notificação|sino notificacao aviso alerta',
  headset: 'Atendimento|atendimento suporte atendente ajuda fone cliente call center',
  headphones: 'Fones de ouvido|fone musica som audio atendimento suporte',
  megaphone: 'Megafone|marketing anuncio campanha divulgacao publicidade aviso',
  mic: 'Microfone|microfone audio som voz gravar', video: 'Vídeo|video chamada filme reuniao camera',
  camera: 'Câmera|camera foto fotografia video', image: 'Imagem|foto imagem fotografia midia galeria',
  music: 'Música|musica som audio', volume: 'Volume|som audio alto falante',
  shopping: 'Compras|compras loja venda ecommerce pedido carrinho comercio',
  cart: 'Carrinho|compras carrinho venda vendas pedidos ecommerce loja',
  basket: 'Cesta|compras carrinho cesta loja', bag: 'Sacola|bolsa sacola compra venda',
  store: 'Loja|venda comercio loja mercado ecommerce', package: 'Pacote|pacote pedido produto encomenda estoque caixa',
  box: 'Caixa|caixa pacote produto estoque envio', truck: 'Entrega|entrega frete caminhao envio transporte logistica pedido',
  credit: 'Crédito|cartao credito debito pagamento financeiro pagar cobranca compra vendas checkout',
  cash: 'Dinheiro|pagamento dinheiro vendas financeiro compra recebimento pagamento',
  wallet: 'Carteira|carteira pagamento dinheiro cobranca saldo financeiro',
  bank: 'Banco|banco agencia pagamento financeiro dinheiro transferencia',
  dollar: 'Dinheiro|dolar dinheiro valor preco vendas pagamento financeiro faturamento',
  currency: 'Moeda|moeda dinheiro valor pagamento financeiro', receipt: 'Recibo|recibo nota fiscal cupom cobranca fatura',
  barcode: 'Código de barras|codigo de barras boleto pagamento', qr: 'QR Code|pix pagamento codigo qr',
  chart: 'Gráfico|grafico dashboard painel estatisticas relatorio dados metricas analise crescimento vendas',
  briefcase: 'Trabalho|negocio empresa trabalho mala pasta emprego servico',
  building: 'Empresa|empresa organizacao predio escritorio negocio negocio equipe cliente pj',
  factory: 'Fábrica|industria fabrica producao', warehouse: 'Depósito|estoque deposito armazenamento logistica',
  shield: 'Proteção|escudo seguro seguranca protecao verificacao privacidade permissao',
  lock: 'Cadeado|cadeado privado fechar senha acesso bloquear seguranca login bloqueio',
  unlock: 'Desbloquear|abrir acesso login senha seguranca cadeado', key: 'Chave|chave senha login acesso token autenticacao credencial',
  check: 'Confirmar|confirmar certo correto sim feito pronto concluido aprovado aprovar ok sucesso aprovado valido validar verificacao',
  badge: 'Selo|selo certificado verificacao aprovado', alert: 'Alerta|alerta atencao erro perigo aviso',
  exclamation: 'Atenção|alerta atencao aviso erro falha', x: 'Fechar|fechar nao cancelar erro recusar negado excluir remover',
  file: 'Arquivo|arquivo documento anexo relatorio contrato ficha papel', folder: 'Pasta|pasta diretorio arquivos organizar',
  clipboard: 'Prancheta|prancheta copiar colar formulario tarefas lista', notebook: 'Caderno|caderno notas anotacao',
  book: 'Livro|livro leitura educacao curso conhecimento documentacao biblioteca', graduation: 'Ensino|escola educacao faculdade curso aula',
  school: 'Escola|escola educacao curso ensino', calendar: 'Calendário|data agenda calendario agendamento compromisso evento reuniao',
  clock: 'Relógio|tempo espera relogio hora prazo atraso agendamento', timer: 'Temporizador|tempo cronometro atraso espera',
  download: 'Baixar|download baixar salvar receber', upload: 'Enviar arquivo|upload enviar importar subir',
  arrow: 'Seta|seta direcao caminho', arrows: 'Setas|setas direcao caminho', link: 'Link|ligacao corrente conexao url atalho',
  heart: 'Coração|coracao amor saude medico favorito curtir', hospital: 'Hospital|hospital medico saude clinica',
  cross: 'Cruz|cruz saude hospital', pill: 'Remédio|farmacia remedio medicamento saude',
  home: 'Casa|casa lar inicio pagina inicial', house: 'Casa|casa lar inicio pagina inicial',
  map: 'Mapa|mapa local localizacao rota endereco destino', pin: 'Marcador|localizacao lugar marcador fixar',
  car: 'Carro|carro automovel transporte veiculo', bike: 'Bicicleta|bicicleta transporte', bus: 'Ônibus|onibus transporte',
  plane: 'Avião|aviao voo viagem transporte', rocket: 'Foguete|foguete lancamento publicar deploy',
  sun: 'Sol|sol clima dia luz', moon: 'Lua|lua noite clima', tree: 'Árvore|arvore natureza planta',
  flower: 'Flor|flor natureza planta', leaf: 'Folha|folha natureza meio ambiente', dog: 'Cachorro|cachorro cao animal pet',
  cat: 'Gato|gato animal pet', bee: 'Abelha|abelha enxame swarm', coffee: 'Café|cafe pausa bebida',
  food: 'Comida|comida alimento restaurante', gamepad: 'Controle|jogo jogos videogame controle',
  palette: 'Paleta|cor cores desenho pintura arte design', pencil: 'Lápis|lapis editar escrever desenho',
  pen: 'Caneta|caneta escrever assinatura editar', lightbulb: 'Ideia|ideia luz lampada solucao',
  star: 'Estrela|estrela favorito avaliacao nota', target: 'Alvo|meta objetivo alvo marketing',
  trophy: 'Troféu|trofeu premio conquista vencedor', gift: 'Presente|presente premio recompensa brinde',
  search: 'Busca|buscar procurar pesquisa lupa localizar', eye: 'Olho|olhar ver visualizar visibilidade',
  plus: 'Adicionar|adicionar criar novo cadastrar mais', minus: 'Remover|menos remover excluir',
  trash: 'Lixeira|lixeira excluir apagar remover', filter: 'Filtro|filtrar funil filtro', funnel: 'Funil|funil filtro vendas',
  circle: 'Círculo|circulo redondo bola', square: 'Quadrado|quadrado', triangle: 'Triângulo|triangulo',
  up: 'Cima|cima subir', down: 'Baixo|baixo descer', right: 'Direita|direita', left: 'Esquerda|esquerda',
  whatsapp: 'WhatsApp|whatsapp whats zap wpp conversa chat mensagem', openai: 'OpenAI|chatgpt gpt ia ai llm agente',
  claude: 'Claude|anthropic ia ai llm agente', gemini: 'Gemini|google inteligencia artificial ia ai llm',
  amazonwebservices: 'AWS|aws amazon web services nuvem', google: 'Google|google login busca',
  googledrive: 'Google Drive|google drive nuvem armazenamento', github: 'GitHub|git programacao desenvolvimento',
};
const nomes: Record<string, string> = {
  'user-round': 'Pessoa', 'users-round': 'Grupo', 'user-plus': 'Novo usuário', 'user-round-check': 'Usuário verificado',
  'bot-message-square': 'Assistente virtual', 'brain-circuit': 'Inteligência artificial', 'monitor-smartphone': 'Computador e celular',
  'hard-drive': 'Disco rígido', 'circuit-board': 'Placa de circuito', 'git-fork': 'Ramificação', 'code-xml': 'Código',
  'message-circle': 'Conversa', 'messages-square': 'Mensagens', 'credit-card': 'Cartão de crédito', 'chart-column': 'Gráfico de barras',
  'shopping-cart': 'Carrinho de compras', 'calendar-days': 'Calendário', 'shield-check': 'Segurança', 'key-round': 'Chave',
  'badge-check': 'Verificação', 'file-text': 'Documento', 'mouse-pointer-click': 'Clique', 'map-pin': 'Localização',
  'circle-check': 'Confirmação', 'brand-aws': 'AWS', 'brand-instagram': 'Instagram', 'brand-github': 'GitHub',
  'brand-google': 'Google', 'brand-whatsapp': 'WhatsApp', 'brand-docker': 'Docker', 'brand-openai': 'OpenAI',
};

export const categorias: Record<string, RegExp> = {
  'Pessoas': /\b(people|user|users|account|contact|person|family|friends|human|baby|man|woman|team|face|mood|avatar)\b/,
  'IA e automação': /\b(agents?|swarm|bot|robot|brain|sparkle|sparkles|ai|openai|claude|anthropic|googlegemini|gemini|automation|workflow|cpu|neural|n8n|webhook|zap|cog|circuit|api|network|kubernetes|docker)\b/,
  'Computadores e redes': /\b(computers?|monitor|laptop|server|network|cloud|ethernet|database|keyboard|mouse|code|terminal|devices?|cpu|memory|hard|wifi|cable|printer|smartphone|cellphone|tablet|router|desktop|webhook|usb|api|globe|git|bluetooth|microchip)\b/,
  'Comunicação': /\b(mail|inbox|message|messages|chat|send|comment|phone|call|headset|at|video|microphone|bell|megaphone|speaker|whatsapp|telegram|email|sms|notification|envelope|instagram|facebook|twitter|linkedin|youtube)\b/,
  'Marcas': /\b(brand|instagram|facebook|twitter|whatsapp|google|github|docker|kubernetes)\b|^simple-icons:/,
  'Negócios e vendas': /\b(chart|graph|briefcase|building|store|shop|package|shopping|cart|basket|cash|currency|coin|dollar|credit|card|wallet|bank|payment|receipt|barcode|money|invoice|sale|discount|truck|box|warehouse|factory|tag|percent|finance)\b/,
  'Segurança': /\b(lock|password|key|fingerprint|shield|safe|security|unlock|spy|login|logout|auth|badge|alert)\b/,
  'Documentos e tempo': /\b(file|calendar|clock|timer|folder|archive|document|clipboard|note|notebook|text|book|paper|list|alarm|date|hourglass|tasks|table|history)\b/,
  'Mídia e arte': /\b(image|camera|audio|music|play|paint|video|palette|brush|photo|movie|mic|headphones|volume|pencil|pen|art|color|movie|film)\b/,
  'Mapas e transporte': /\b(map|car|pin|bus|train|plane|airplane|bike|truck|boat|ship|road|motorbike|route|compass|navigation|location|home|house)\b/,
  'Saúde e natureza': /\b(medical|hospital|heart|flower|tree|leaf|doctor|pill|sun|cloud|moon|dog|cat|animal|bird|fish|weather|food|fruit|paw|bug|bee|plant|water)\b/,
  'Setas e formas': /\b(arrow|arrows|chevron|direction|circle|triangle|square|diamond|shape|rectangle|polygon|hexagon|star|line|dots|plus|minus|check)\b/,
};
export const colecoes = ['Rabiscaí', 'Lucide', 'Tabler', 'Material Design', 'Simple Icons'];
const normal = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const palavras = (s: string) => s.split(' ').filter(p => p && !['de','do','da','em','e','dos','das'].includes(p));
const sinonimos: Record<string, string[]> = apelidos;
const traduzir = (k: string) => Object.hasOwn(termos, k) ? termos[k] : '';
const preferenciais: Record<string, string> = {
  equipe: 'users', time: 'people', turma: 'people', peaple: 'people', colaboradores: 'people',
  agente: 'bot', agentes: 'swarm', robo: 'bot', computadores: 'computers', redes: 'network',
  pessoas: 'people', pessoa: 'user-round', usuarios: 'users-round', grupo: 'people', avatares: 'users-round',
  tecnologia: 'cpu', automacao: 'workflow', computador: 'computer', sistemas: 'computers', maquinas: 'computers',
  servicos: 'server', cliente: 'user-round', nuvens: 'cloud', marketing: 'megaphone', pix: 'qr-code',
};
const favoritos = new Set(principais);
const ordem = [...principais, ...todos.split(' ').filter(id => !favoritos.has(id))];
const entrada = (id: string) => {
  const base = id.replace(/^[^:]+:/, '');
  const raiz = base.replace(/^brand-/, '');
  const nome = (Object.hasOwn(nomes, base) ? nomes[base] : traduzir(raiz).split('|')[0]) || nomeBasico(id);
  const partes = raiz.split('-');
  const termosBusca = partes.map(traduzir).join(' ');
  const tags = normal([nome, termosBusca, ...(Object.hasOwn(sinonimos, id) ? sinonimos[id] : [])].join(' '));
  return { id, nome, colecao: colecaoDe(id), raiz: normal(raiz), rotulo: normal(nome), tags: ' ' + tags + ' ' };
};
let indice: ReturnType<typeof entrada>[];

export function buscarIcones(termo = '', categoria = '', colecao = '') {
  const consulta = normal(termo);
  const tokens = palavras(consulta);
  const junto = consulta.replaceAll(' ', ''), comTracos = consulta.replaceAll(' ', '-');
  const filtrar = Object.hasOwn(categorias, categoria) ? categorias[categoria] : null;
  const melhor = Object.hasOwn(preferenciais, consulta) ? preferenciais[consulta] : undefined;
  const grupos: ReturnType<typeof entrada>[][] = [[], [], [], [], []];
  indice ??= ordem.map(entrada);
  for (const item of indice) {
    if ((colecao && item.colecao !== colecao) || (filtrar && !filtrar.test(item.id))) continue;
    const { id, raiz, tags } = item;
    if (melhor === id) grupos[0].unshift(item);
    else if (!consulta || id === termo || raiz === consulta) grupos[0].push(item);
    else if (raiz.startsWith(consulta + ' ') || item.rotulo === consulta || raiz === junto) grupos[1].push(item);
    else if (tags.includes(' ' + consulta + ' ') || (' ' + raiz + ' ').includes(' ' + consulta + ' ')) grupos[2].push(item);
    else if (tokens.length && tokens.every(t => t.length < 3 ? (' ' + raiz + ' ' + tags + ' ').includes(' ' + t + ' ') : raiz.includes(t) || tags.includes(t))) grupos[3].push(item);
    else if (consulta.length > 2 && id.includes(comTracos)) grupos[4].push(item);
  }
  return grupos.flat();
}
