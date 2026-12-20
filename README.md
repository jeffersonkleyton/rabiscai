# Rabiscaí

Editor de fluxogramas, mapas mentais e documentos com traço de rabisco, feito para trabalhar junto com agentes de IA. Você desenha à mão livre ou pede para um agente montar o fluxo, e acompanha a construção peça por peça, ao vivo, na tela.

**No ar:** [fluxos.prismapps.com.br](https://fluxos.prismapps.com.br) (dá para desenhar sem conta; o login com Google ainda está em modo de teste).

> **English summary.** Rabiscaí is an AI-first, hand-drawn flowchart and mind map editor with Notion-style documents. Agents build diagrams and write documents through an MCP server (15 tools) and the canvas animates each change live. It runs locally (Vite + Node) and on Cloudflare Workers with Durable Objects for sessions and real-time sync, D1 for user accounts (email and password or Google), and either the account itself or Google Drive for storage. It ships a 20k-icon library with bilingual search. Most of the code was written by AI coding agents under my direction; this README explains how.

## Por que "AI-first"

A IA não é um botão a mais no editor. O editor foi desenhado para ser operado por um agente desde o primeiro dia:

- **MCP como interface principal.** Um servidor MCP expõe 15 ferramentas (`criar_quadro`, `montar_fluxo`, `montar_mapa`, `aplicar`, `organizar`, `buscar_icones`, `ler_quadro`, `mostrar_quadro`, `listar_quadros`, `listar_pastas`, `criar_pasta`, `mover_quadro`, `criar_documento`, `ler_documento`, `editar_documento`). Documentos entram e saem em Markdown. Qualquer cliente MCP (Claude Code, Codex, Claude Desktop…) consegue desenhar.
- **Operações em vez de pixels.** O agente descreve intenção ("etapa", "decisão", "liga A em B", "ícone de banco de dados") e o editor resolve posição, forma e roteamento das setas com layout automático (dagre).
- **Construção ao vivo.** Cada mudança do agente é gravada primeiro e depois animada: a câmera vai até a área, as formas aparecem uma a uma e as setas são desenhadas. Se a aba estiver oculta, a animação toca quando você volta.
- **Edição concorrente segura.** Toda escrita leva a revisão que o agente leu. Se você editou no meio do caminho, a escrita dele é recusada em vez de sobrescrever a sua.
- **Acesso com escopo.** Na versão web, o agente recebe uma chave MCP gerada pelo próprio usuário, válida por uma hora e revogável, presa à sessão dele. Ela não troca de conta, não gera outra chave e não apaga arquivos.
- **Barra de IA local.** No editor local, `/` abre um pedido em linguagem natural que roda o CLI do Claude em modo headless, usando o mesmo MCP.

## Funcionalidades

- Formas, setas e textos com aparência de desenho à mão (Rough.js sobre React Flow).
- Mapas mentais: tema central, ramos coloridos para os dois lados e galhos curvos. `Tab` cria um filho, `Enter` cria um irmão, `F2` edita e `Delete` apaga o ramo inteiro. O layout se refaz sozinho.
- Documentos em blocos, como no Notion: títulos, listas, tarefas, listas recolhíveis, citações, código, tabelas, imagens coladas ou por link, cores e menu `/` em português. Abrem arquivos `.md`, baixam em Markdown, JSON editável ou PDF pela impressão, e mostram ao vivo o que outra aba ou um agente salvou.
- Caneta e borracha (`P` e `E`) nos fluxogramas e mapas mentais: traço à mão com pressão real da caneta de tablet, sete cores, três espessuras e marca-texto. Cada traço se move, se estica e se apaga como uma forma, entra no desfazer e sai no PNG. A borracha leva o traço inteiro que tocar.
- Bloco **Rabisco** nos documentos (menu `/`): uma área para desenhar com as mesmas ferramentas, altura ajustável pela borda de baixo e desfazer próprio. No Markdown baixado, o desenho vai como imagem PNG.
- Biblioteca com **20.744 ícones** (Lucide, Tabler, Material Design Icons, Simple Icons e desenhos próprios), busca em português e inglês, carregados sob demanda em lotes.
- Abrir e salvar no computador (`⌘O` / `⌘S`) com a File System Access API, detectando quando o arquivo mudou fora do editor.
- Download em PNG (desenhos), Markdown (documentos) e JSON editável (`.fluxos.json`).
- Conta com e-mail e senha: cadastro, entrada, recuperação de senha por e-mail e itens guardados na própria conta.
- Login com Google, cadastro permanente e quadros guardados no Google Drive do usuário (escopo `drive.file`, só os arquivos do app). Uma conta por e-mail, com senha, Google ou os dois.
- Rascunhos temporários por sessão, sincronizados entre abas em tempo real.

## Arquitetura

```
src/            Editor React (compartilhado entre local e web)
servidor/       API do modo local (middleware do Vite): sessões, Drive, barra de IA
mcp/            Servidor MCP (stdio) que fala com o modo local ou com o site
catalogo/       Gerador do catálogo de ícones a partir das coleções Iconify
public/icones/  Catálogo gerado (vetores + índice de busca + licenças)
nuvem/          Versão web: Worker da Cloudflare, Durable Object, D1, testes
testes/         Testes do modo local
```

**Versão web (Cloudflare)**

| Peça | Papel |
| --- | --- |
| Worker | Serve o editor e a API, faz o OAuth com o Google e fala com o Drive. |
| Durable Object (um por sessão) | Rascunhos, controle de revisão, estado do OAuth e WebSocket com hibernação para eventos ao vivo. Um alarme apaga a sessão depois de 12 horas parada. |
| Durable Object (um por conta) | Itens e pastas guardados na conta, até 500 itens e 100 MB. |
| D1 | Contas: nome, e-mail, hash da senha, ID do Google, datas de acesso e o pedido de nova senha em aberto. Não guarda tokens do Google nem desenhos. |
| Google Drive | Armazenamento definitivo dos quadros, na conta do próprio usuário. |

Segurança: tokens do Google cifrados dentro da sessão, cookie `__Host-` com `Secure`/`HttpOnly`/`SameSite=Lax`, chave do cookie trocada no login e no logout, CSP sem scripts de terceiros, URLs de OAuth fora dos logs.

### E-mail e senha

- A senha vira hash PBKDF2-SHA256 com 100 mil iterações e sal próprio. Um e-mail sem conta passa pelo mesmo cálculo, para o tempo de resposta não revelar quem tem cadastro.
- Entrada errada sempre responde "E-mail ou senha incorretos.". Cinco erros seguidos bloqueiam a conta por 15 minutos, e as rotas de conta têm limite de tentativas por IP.
- O link de nova senha vale 1 hora e funciona uma vez. O banco guarda só o hash do token. Trocar a senha encerra as outras sessões da conta.
- O e-mail sai pelo Cloudflare Email Service. Os logs não registram e-mail, senha, token nem link.

## Como foi construído

O projeto foi feito em poucos dias, com agentes de código escrevendo a maior parte do código e eu no papel de produto, arquitetura e revisão.

- **Agentes:** Codex e Claude Code, orquestrados pelo [T3 Code](https://t3.codes). Eu descrevia o comportamento, revisava as decisões e testava; os agentes implementavam, escreviam os testes e publicavam.
- **Skills de agente:** skills da Cloudflare (Workers, Durable Objects, CLI) para deploy e boas práticas, e skills de design para a interface.
- **Verificação:** cada entrega passava por testes automatizados e por um teste no navegador antes de subir. Os testes da web rodam o Worker compilado no Miniflare, com o Google simulado.
- **Regras que dei aos agentes:** nunca perder rascunho do usuário em uma atualização, nunca colocar segredo no repositório ou em log, isolar sessões entre contas e testar com dados fictícios.

**Stack:** TypeScript, React 19, @xyflow/react, Rough.js, perfect-freehand, dagre, BlockNote (editor de documentos, MPL-2.0), Zod, Vite, Node.js, Model Context Protocol SDK, Cloudflare Workers, Durable Objects, D1, Google OAuth e Drive API, `node:test` e Miniflare.

## Rodar localmente

Requer Node.js 26.

```sh
npm ci
npm run dev        # http://127.0.0.1:4330
node --test testes/fluxos.test.mjs
```

O login com Google no modo local precisa de um cliente OAuth próprio, configurado pela própria tela de login (fica em `~/.config/fluxos/google.json`, fora do projeto).

Para a versão web com contas, rode `npm run dev` dentro de `nuvem/`. Ela abre em http://127.0.0.1:4330 com D1, Durable Objects e e-mail simulados. Os e-mails não saem da máquina. O terminal mostra o caminho do arquivo com o texto de cada um. Se existir `~/.config/fluxos/google.json`, o script gera o `nuvem/.dev.vars` com esse cliente e o login com Google também funciona.

### Conectar um agente

Cadastre no seu cliente MCP um servidor stdio:

```json
{ "command": "node", "args": ["/caminho/para/rabiscai/mcp/servidor.mjs"] }
```

Para usar com o site em vez do modo local, defina `FLUXOS_URL` com o endereço do site e `FLUXOS_MCP_TOKEN` com a chave gerada em **Gerenciar conta → Conectar MCP**.

### Publicar a versão web

Na pasta `nuvem/`: copie `cloudflare.config.example.ts` para `cloudflare.config.ts`, defina `CLOUDFLARE_ACCOUNT_ID`, `RABISCAI_DOMINIO`, `RABISCAI_D1_ID`, `RABISCAI_LIMITE_ID` (namespace do limite de tentativas) e `RABISCAI_EMAIL_REMETENTE` (endereço de um domínio habilitado no Email Service), aplique as migrações de `migrations/` no D1 em ordem e cadastre os segredos `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no Worker.

```sh
npm ci && npm run build && npm run check
npm run deploy
```

## Ícones e licenças

As coleções de ícones mantêm suas licenças originais (ISC, MIT, Apache 2.0 e CC0), listadas em [`public/icones/licencas.txt`](public/icones/licencas.txt). As marcas pertencem a seus titulares.
