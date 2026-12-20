// O verificador nunca apresenta a janela nem envia eventos ao aplicativo ativo.
import AppKit
import WebKit

@MainActor
final class Verificacao {
  let janela = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: 1280, height: 820),
                        styleMask: [.borderless], backing: .buffered, defer: false)
  var navegador: Navegador!
  var ponte: Ponte?
  var falhas = 0

  func conferir(_ ok: Bool, _ texto: String) {
    print((ok ? "ok    " : "FALHOU") + "  " + texto)
    if !ok { falhas += 1 }
  }

  func esperar(_ ms: UInt64) async { try? await Task.sleep(nanoseconds: ms * 1_000_000) }

  func js(_ codigo: String) async -> Any? {
    try? await navegador.web.evaluateJavaScript(codigo)
  }

  func ate(_ condicao: String) async -> Bool {
    for _ in 0..<60 {
      if await js("!!(\(condicao))") as? Bool == true { return true }
      await esperar(200)
    }
    print(await js("document.body.innerText.slice(0,300)") ?? "?")
    return false
  }

  func clicar(_ nome: String) async {
    let botao = "[...document.querySelectorAll('button,[role=menuitem]')].find(b => b.offsetParent && b.innerText.trim().startsWith(\(nome.debugDescription)))"
    conferir(await ate(botao), nome)
    _ = await js("\(botao)?.click()")
  }

  func tecla(_ letra: String, _ codigo: UInt16, _ mods: NSEvent.ModifierFlags = []) async {
    for tipo in [NSEvent.EventType.keyDown, .keyUp] {
      guard let evento = NSEvent.keyEvent(with: tipo, location: .zero, modifierFlags: mods,
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: janela.windowNumber, context: nil,
          characters: letra, charactersIgnoringModifiers: letra, isARepeat: false, keyCode: codigo)
      else { return conferir(false, "evento de teclado") }
      janela.sendEvent(evento)
    }
    await esperar(120)
  }

  func digitar(_ seletor: String) async {
    guard await ate("document.querySelector('\(seletor)')") else { return conferir(false, seletor) }
    await esperar(700)
    _ = await js("document.querySelector('\(seletor)').focus()")
    let texto = "ação é ótima"
    let campo = "document.querySelector('\(seletor)')?.textContent"
    let codigos: [UInt16] = [0, 8, 0, 31, 49, 14, 49, 31, 17, 34, 46, 0]
    for (c, codigo) in zip(texto, codigos) {
      await tecla(String(c), codigo)
    }
    let valor = await js(campo) as? String
    conferir(valor == texto, "\(seletor) DOM = \(valor ?? "?")")
    if let cliente = navegador.web.inputContext?.client as? NSTextInputClient {
      let atual = NSRange(location: NSNotFound, length: 0)
      cliente.setMarkedText("´", selectedRange: NSRange(location: 1, length: 0), replacementRange: atual)
      await esperar(150)
      cliente.insertText("á", replacementRange: atual)
      await esperar(200)
    } else {
      conferir(false, "cliente de texto do WebKit")
    }
    conferir(await js(campo) as? String == texto + "á", "á")
    await tecla("\u{7f}", 51)
    conferir(await js(campo) as? String == texto, "Backspace")
  }

  func rodar() async {
    NSApp.mainMenu = Menus.principal(recarregar: #selector(WKWebView.reload(_:)), alvo: nil)
    guard let nova = try? Ponte() else { return conferir(false, "criar ponte") }
    ponte = nova
    let erro: Error? = await withCheckedContinuation { c in nova.abrir { c.resume(returning: $0) } }
    guard erro == nil else { return conferir(false, "ponte indisponível em \(Endereco.ponte)") }
    navegador = Navegador(dados: .nonPersistent()) {}
    navegador.web.uiDelegate = nil
    navegador.web.configuration.userContentController.removeScriptMessageHandler(forName: "arquivos")
    janela.contentView = navegador.web
    conferir(janela.makeFirstResponder(navegador.web), "foco no WebKit")
    await clicar("Usar sem conta")
    // O WebKit suspende requestAnimationFrame em janelas ocultas. O mapa agenda
    // a criação do filho no próximo quadro, depois do blur.
    _ = await js("""
      if (document.hidden) {
        window.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 16)
        window.cancelAnimationFrame = clearTimeout
      }
      """)
    await clicar("Mapa mental")
    await digitar(".react-flow__node .editavel")
    await tecla("\t", 48)
    await esperar(1000)
    conferir(await ate("document.querySelectorAll('.react-flow__node').length === 2"), "Tab abre ramo")
    await tecla("b", 11)
    await tecla("\r", 36)
    await esperar(300)
    conferir(await js("!document.querySelector('.editavel')") as? Bool == true, "Enter confirma")
    // O mapa copia nós em memória. Bloqueia só a ação padrão do navegador
    // para que o teste não leia nem substitua a área de transferência do Mac.
    _ = await js("""
      window.addEventListener('keydown', e => {
        if (e.metaKey && ['c','v'].includes(e.key)) e.preventDefault()
      }, true)
      """)
    conferir(await ate("document.querySelector('.react-flow__node .rotulo-forma')?.textContent === 'ação é ótima'"), "texto confirmado no mapa")
    await tecla("a", 0, .command)
    await tecla("c", 8, .command)
    await tecla("v", 9, .command)
    conferir(await ate("[...document.querySelectorAll('.react-flow__node .rotulo-forma')].filter(n => n.textContent === 'ação é ótima').length === 2"), "⌘C e ⌘V duplicam bloco com texto")
    for _ in 0..<5 {
      if await js("document.querySelectorAll('.react-flow__node').length") as? Int == 1 { break }
      await tecla("z", 6, .command)
      await esperar(300)
    }
    await esperar(400)
    conferir(await js("document.querySelectorAll('.react-flow__node').length") as? Int == 1, "⌘Z desfaz ramo")
    await clicar("Novo")
    await clicar("Documento")
    await digitar(".ProseMirror")
    await tecla("\r", 36)
    await esperar(300)
    conferir(await ate("document.querySelectorAll('.ProseMirror .bn-block').length === 2"), "Enter cria parágrafo")
    await tecla("\t", 48)
    await esperar(300)
    conferir(await ate("document.querySelector('.ProseMirror .bn-block .bn-block')"), "Tab recua parágrafo")
    await tecla("z", 6, .command)
    conferir(await ate("!document.querySelector('.ProseMirror .bn-block .bn-block')"), "⌘Z desfaz recuo")
    navegador.web.stopLoading()
    janela.contentView = nil
  }
}

setvbuf(stdout, nil, _IOLBF, 0)
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
DispatchQueue.global().asyncAfter(deadline: .now() + 90) { exit(2) }
Task { @MainActor in
  let teste = Verificacao()
  await teste.rodar()
  exit(teste.falhas == 0 ? 0 : 1)
}
app.run()
