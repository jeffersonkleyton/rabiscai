import AppKit

/// Do clique no ícone até o Rabiscaí na tela.
enum Etapa {
  case conferindo
  /// O app subiu o servidor e espera o /healthz. `saiu` marca quando o processo terminou antes de responder.
  case ligando(desde: Date, saiu: Date?)
  case aberto
  case falhou(String)
}

final class Aplicativo: NSObject, NSApplicationDelegate, NSWindowDelegate {
  private let janela = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
                                styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
  private let espera = TelaDeEspera()
  private let instalacao = Instalacao.doPacote()
  private var ponte: Ponte?
  private var navegador: Navegador?
  private var titulo: NSKeyValueObservation?
  private var etapa = Etapa.conferindo { didSet { mostrar() } }

  func applicationDidFinishLaunching(_ aviso: Notification) {
    NSApp.mainMenu = Menus.principal(recarregar: #selector(recarregar), alvo: self)
    janela.title = "Rabiscaí"
    janela.minSize = NSSize(width: 720, height: 480)
    janela.delegate = self
    janela.center()
    janela.setFrameAutosaveName("Rabiscai")
    janela.tabbingMode = .disallowed
    espera.aoTentar = { [weak self] in self?.iniciar() }
    espera.aoVerRegistro = { [weak self] in
      if let registro = self?.instalacao?.registro { NSWorkspace.shared.open(registro) }
    }
    janela.contentView = espera
    apresentar()
    iniciar()
  }

  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
    apresentar()
    return true
  }

  private func apresentar() {
    NSApp.activate(ignoringOtherApps: true)
    janela.makeKeyAndOrderFront(nil)
    focarEditor()
  }

  func windowDidBecomeKey(_ aviso: Notification) {
    focarEditor()
  }

  private func focarEditor() {
    guard let web = navegador?.web, janela.contentView === web else { return }
    // Preserva a composição em curso se o WebKit já está recebendo a digitação.
    if let atual = janela.firstResponder as? NSView, atual === web || atual.isDescendant(of: web) { return }
    janela.makeFirstResponder(web)
  }

  /// Fechar a janela só a esconde: o quadro aberto continua igual quando o ícone do Dock é clicado de novo.
  func windowShouldClose(_ janela: NSWindow) -> Bool {
    janela.orderOut(nil)
    return false
  }

  @objc func recarregar() {
    Servidor.saude { [self] ok in
      if ok, case .aberto = etapa { navegador?.web.reload() } else { iniciar() }
    }
  }

  private func iniciar() {
    etapa = .conferindo
    Servidor.saude { [self] ok in ok ? abrir() : ligar() }
  }

  private func ligar() {
    guard let instalacao else { return etapa = .falhou("O app foi montado sem a pasta do Rabiscaí. Rode mac/construir.sh.") }
    do {
      try Servidor.ligar(instalacao) { [weak self] in
        guard let self, case .ligando(let desde, nil) = etapa else { return }
        etapa = .ligando(desde: desde, saiu: Date())
      }
      etapa = .ligando(desde: Date(), saiu: nil)
      esperar()
    } catch {
      etapa = .falhou(error.localizedDescription)
    }
  }

  private func esperar() {
    Servidor.saude { [self] ok in
      guard case .ligando(let desde, let saiu) = etapa else { return }
      if ok { return abrir() }
      // Outro processo pode estar subindo o mesmo servidor; por isso a espera continua um pouco depois da saída.
      if Date().timeIntervalSince(desde) > 180 || saiu.map({ Date().timeIntervalSince($0) > 15 }) == true {
        return etapa = .falhou("O servidor local não respondeu. O registro mostra o motivo.")
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.esperar() }
    }
  }

  private func abrir() {
    if ponte != nil { return mostrarRabiscai() }
    do {
      let nova = try Ponte()
      nova.abrir { [self] erro in
        if erro != nil { return etapa = .falhou("A porta 4337 já está em uso. Feche o outro programa que usa essa porta.") }
        ponte = nova
        mostrarRabiscai()
      }
    } catch {
      etapa = .falhou(error.localizedDescription)
    }
  }

  private func mostrarRabiscai() {
    guard let navegador else {
      let novo = Navegador { [weak self] in self?.etapa = .aberto }
      titulo = novo.web.observe(\.title) { [weak self] web, _ in
        self?.janela.title = web.title.flatMap { $0.isEmpty ? nil : $0 } ?? "Rabiscaí"
      }
      navegador = novo
      return
    }
    navegador.web.reload()
    etapa = .aberto
  }

  private func mostrar() {
    switch etapa {
    case .conferindo: espera.esperando("Abrindo o Rabiscaí…")
    case .ligando: espera.esperando("Ligando o servidor local. Isso leva até um minuto.")
    case .falhou(let motivo): espera.falhou(motivo, temRegistro: instalacao != nil)
    case .aberto:
      guard let web = navegador?.web, janela.contentView !== web else { return }
      janela.contentView = web
      janela.initialFirstResponder = web
      focarEditor()
      return
    }
    if janela.contentView !== espera { janela.contentView = espera }
  }
}

/// A tela nativa enquanto o servidor sobe, e o aviso quando ele não sobe.
final class TelaDeEspera: NSView {
  var aoTentar: () -> Void = {}
  var aoVerRegistro: () -> Void = {}
  private let roda = NSProgressIndicator()
  private let texto = NSTextField(wrappingLabelWithString: "")
  private let botoes = NSStackView()

  override init(frame: NSRect) {
    super.init(frame: frame)
    let icone = NSImageView(image: NSApp.applicationIconImage)
    icone.translatesAutoresizingMaskIntoConstraints = false
    icone.widthAnchor.constraint(equalToConstant: 112).isActive = true
    icone.heightAnchor.constraint(equalToConstant: 112).isActive = true
    roda.style = .spinning
    roda.controlSize = .small
    texto.alignment = .center
    texto.textColor = .secondaryLabelColor
    texto.font = .systemFont(ofSize: 14)
    texto.preferredMaxLayoutWidth = 380
    let tentar = NSButton(title: "Tentar de novo", target: self, action: #selector(tentar))
    tentar.keyEquivalent = "\r"
    botoes.addArrangedSubview(NSButton(title: "Ver registro", target: self, action: #selector(verRegistro)))
    botoes.addArrangedSubview(tentar)
    botoes.spacing = 12
    let pilha = NSStackView(views: [icone, roda, texto, botoes])
    pilha.orientation = .vertical
    pilha.spacing = 16
    pilha.translatesAutoresizingMaskIntoConstraints = false
    addSubview(pilha)
    NSLayoutConstraint.activate([
      pilha.centerXAnchor.constraint(equalTo: centerXAnchor),
      pilha.centerYAnchor.constraint(equalTo: centerYAnchor, constant: -24),
    ])
  }

  required init?(coder: NSCoder) { nil }

  func esperando(_ mensagem: String) {
    texto.stringValue = mensagem
    roda.isHidden = false
    roda.startAnimation(nil)
    botoes.isHidden = true
  }

  func falhou(_ motivo: String, temRegistro: Bool) {
    texto.stringValue = motivo
    roda.stopAnimation(nil)
    roda.isHidden = true
    botoes.isHidden = false
    botoes.arrangedSubviews.first?.isHidden = !temRegistro
  }

  @objc private func tentar() { aoTentar() }
  @objc private func verRegistro() { aoVerRegistro() }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let aplicativo = Aplicativo()
app.delegate = aplicativo
app.run()
