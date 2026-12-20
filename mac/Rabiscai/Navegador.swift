import AppKit
import UniformTypeIdentifiers
import WebKit

/// A janela web do Rabiscaí: navegação, downloads, diálogos e os arquivos escolhidos nos painéis do macOS.
final class Navegador: NSObject {
  let web: WKWebView
  private let aoCarregar: () -> Void
  private var carregou = false
  private var destinos: [ObjectIdentifier: URL] = [:]
  /// Arquivos que a pessoa escolheu num painel. A página só lê e grava estes.
  private var escolhidos: [String: URL] = [:]

  init(dados: WKWebsiteDataStore = .default(), aoCarregar: @escaping () -> Void) {
    self.aoCarregar = aoCarregar
    let configuracao = WKWebViewConfiguration()
    configuracao.websiteDataStore = dados
    // O Google recusa login dentro de app quando o navegador não se apresenta como Safari.
    configuracao.applicationNameForUserAgent = "Version/26.0 Safari/605.1.15"
    configuracao.preferences.isElementFullscreenEnabled = true
    web = WKWebView(frame: .zero, configuration: configuracao)
    super.init()
    if let caminho = Bundle.main.url(forResource: "arquivos", withExtension: "js"), let codigo = try? String(contentsOf: caminho, encoding: .utf8) {
      configuracao.userContentController.addUserScript(WKUserScript(source: codigo, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    configuracao.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "arquivos")
    web.navigationDelegate = self
    web.uiDelegate = self
    web.isInspectable = true
    web.load(URLRequest(url: Endereco.app))
  }

  private var janela: NSWindow? { web.window }

  static func doApp(_ url: URL) -> Bool { url.host == "127.0.0.1" && url.port == Endereco.portaPonte }

  /// O Google devolve o login para o servidor (porta 4330). Dentro do app ele precisa voltar pela ponte.
  static func retornoDoGoogle(_ url: URL) -> URL? {
    guard url.host == "127.0.0.1", url.port == Endereco.portaServidor,
          var partes = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    partes.port = Endereco.portaPonte
    return partes.url
  }

  static func doGoogle(_ url: URL) -> Bool {
    guard url.scheme == "https", let host = url.host else { return false }
    return ["google.com", "google.com.br", "gstatic.com", "youtube.com"].contains { host == $0 || host.hasSuffix("." + $0) }
  }

  private func destinoLivre(_ nome: String) -> URL {
    let pasta = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
    let arquivo = (nome as NSString).lastPathComponent.isEmpty ? "Rabiscaí" : (nome as NSString).lastPathComponent
    // "fluxo.fluxos.json" vira "fluxo (2).fluxos.json", como no Safari.
    let base = arquivo.split(separator: ".", maxSplits: 1).first.map(String.init) ?? arquivo
    let extensao = arquivo.dropFirst(base.count)
    var url = pasta.appendingPathComponent(arquivo)
    var n = 2
    while FileManager.default.fileExists(atPath: url.path) {
      url = pasta.appendingPathComponent("\(base) (\(n))\(extensao)")
      n += 1
    }
    return url
  }
}

extension Navegador: WKNavigationDelegate {
  func webView(_ webView: WKWebView, decidePolicyFor acao: WKNavigationAction, preferences: WKWebpagePreferences,
               decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
    guard let url = acao.request.url else { return decisionHandler(.cancel, preferences) }
    if acao.shouldPerformDownload { return decisionHandler(.download, preferences) }
    if let retorno = Navegador.retornoDoGoogle(url) {
      decisionHandler(.cancel, preferences)
      webView.load(URLRequest(url: retorno))
      return
    }
    let principal = acao.targetFrame?.isMainFrame ?? true
    if Navegador.doApp(url) || ["about", "blob", "data"].contains(url.scheme) || !principal || Navegador.doGoogle(url) {
      return decisionHandler(.allow, preferences)
    }
    // Arquivo solto fora da área que aceita arraste: a janela não troca a página por ele.
    if url.isFileURL { return decisionHandler(.cancel, preferences) }
    NSWorkspace.shared.open(url)
    decisionHandler(.cancel, preferences)
  }

  func webView(_ webView: WKWebView, decidePolicyFor resposta: WKNavigationResponse,
               decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    decisionHandler(resposta.canShowMIMEType ? .allow : .download)
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = self
  }

  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    download.delegate = self
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard !carregou else { return }
    carregou = true
    aoCarregar()
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    webView.reload()
  }
}

extension Navegador: WKDownloadDelegate {
  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                completionHandler: @escaping (URL?) -> Void) {
    let destino = destinoLivre(suggestedFilename)
    destinos[ObjectIdentifier(download)] = destino
    completionHandler(destino)
  }

  func downloadDidFinish(_ download: WKDownload) {
    guard let destino = destinos.removeValue(forKey: ObjectIdentifier(download)) else { return }
    // Faz a pilha de Downloads do Dock pular, como num download do Safari.
    DistributedNotificationCenter.default().post(name: .init("com.apple.DownloadFileFinished"), object: destino.path)
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    destinos.removeValue(forKey: ObjectIdentifier(download))
    NSLog("Rabiscaí: download falhou: %@", error.localizedDescription)
  }
}

extension Navegador: WKUIDelegate {
  /// Links com target=_blank abrem no navegador padrão.
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
               for acao: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = acao.request.url {
      if Navegador.doApp(url) { webView.load(acao.request) } else { NSWorkspace.shared.open(url) }
    }
    return nil
  }

  func webView(_ webView: WKWebView, runOpenPanelWith parametros: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
               completionHandler: @escaping ([URL]?) -> Void) {
    let painel = NSOpenPanel()
    painel.allowsMultipleSelection = parametros.allowsMultipleSelection
    painel.canChooseDirectories = parametros.allowsDirectories
    painel.canChooseFiles = true
    mostrar(painel) { completionHandler($0 ? painel.urls : nil) }
  }

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage mensagem: String, initiatedByFrame frame: WKFrameInfo,
               completionHandler: @escaping () -> Void) {
    perguntar(mensagem, botoes: ["OK"]) { _ in completionHandler() }
  }

  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage mensagem: String, initiatedByFrame frame: WKFrameInfo,
               completionHandler: @escaping (Bool) -> Void) {
    perguntar(mensagem, botoes: ["OK", "Cancelar"]) { completionHandler($0 == .alertFirstButtonReturn) }
  }

  private func perguntar(_ mensagem: String, botoes: [String], _ resposta: @escaping (NSApplication.ModalResponse) -> Void) {
    let alerta = NSAlert()
    alerta.messageText = mensagem
    botoes.forEach { alerta.addButton(withTitle: $0) }
    guard let janela else { return resposta(alerta.runModal()) }
    alerta.beginSheetModal(for: janela, completionHandler: resposta)
  }

  private func mostrar(_ painel: NSSavePanel, _ escolheu: @escaping (Bool) -> Void) {
    guard let janela else { return escolheu(painel.runModal() == .OK) }
    painel.beginSheetModal(for: janela) { escolheu($0 == .OK) }
  }
}

extension Navegador: WKScriptMessageHandlerWithReply {
  func userContentController(_ controlador: WKUserContentController, didReceive mensagem: WKScriptMessage,
                             replyHandler responder: @escaping (Any?, String?) -> Void) {
    let origem = mensagem.frameInfo.securityOrigin
    guard mensagem.frameInfo.isMainFrame, origem.host == "127.0.0.1", origem.port == Endereco.portaPonte,
          let corpo = mensagem.body as? [String: Any], let acao = corpo["acao"] as? String else {
      return responder(nil, "Pedido de arquivo recusado.")
    }
    switch acao {
    case "abrir": abrir(extensoes: corpo["extensoes"] as? [String] ?? [], responder)
    case "salvar": salvar(nome: corpo["nome"] as? String ?? "", responder)
    case "ler", "gravar":
      guard let id = corpo["id"] as? String, let url = escolhidos[id] else { return responder(nil, "Arquivo não escolhido.") }
      do {
        if acao == "gravar" {
          guard let texto = corpo["base64"] as? String, let dados = Data(base64Encoded: texto) else {
            return responder(nil, "Conteúdo inválido.")
          }
          try dados.write(to: url, options: .atomic)
          return responder(true, nil)
        }
        let dados = try Data(contentsOf: url)
        let alterado = (try url.resourceValues(forKeys: [.contentModificationDateKey])).contentModificationDate ?? Date()
        responder(["base64": dados.base64EncodedString(), "alterado": (alterado.timeIntervalSince1970 * 1000).rounded()], nil)
      } catch {
        responder(nil, error.localizedDescription)
      }
    default: responder(nil, "Ação desconhecida.")
    }
  }

  private func registrar(_ url: URL) -> [String: String] {
    let id = UUID().uuidString
    escolhidos[id] = url
    return ["id": id, "nome": url.lastPathComponent]
  }

  private func abrir(extensoes: [String], _ responder: @escaping (Any?, String?) -> Void) {
    let painel = NSOpenPanel()
    painel.allowsMultipleSelection = false
    painel.canChooseDirectories = false
    let tipos = extensoes.compactMap { UTType(filenameExtension: $0) }
    if !tipos.isEmpty { painel.allowedContentTypes = tipos }
    mostrar(painel) { [self] escolheu in responder(escolheu ? painel.url.map(registrar) : nil, nil) }
  }

  private func salvar(nome: String, _ responder: @escaping (Any?, String?) -> Void) {
    let painel = NSSavePanel()
    painel.nameFieldStringValue = nome
    painel.canCreateDirectories = true
    painel.isExtensionHidden = false
    mostrar(painel) { [self] escolheu in responder(escolheu ? painel.url.map(registrar) : nil, nil) }
  }
}
