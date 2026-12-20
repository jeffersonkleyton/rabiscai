import AppKit

/// Os menus de um app de Mac, em português. Os atalhos que a página não usa chegam aqui.
enum Menus {
  static func principal(recarregar: Selector, alvo: AnyObject?) -> NSMenu {
    let principal = NSMenu()
    let janela = menu("Janela", [
      item("Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m"),
      item("Zoom", #selector(NSWindow.performZoom(_:))),
      .separator(),
      item("Trazer tudo para a frente", #selector(NSApplication.arrangeInFront(_:))),
    ])
    for submenu in [
      menu("Rabiscaí", [
        item("Sobre o Rabiscaí", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
        .separator(),
        item("Ocultar Rabiscaí", #selector(NSApplication.hide(_:)), "h"),
        item("Ocultar os outros", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
        item("Mostrar todos", #selector(NSApplication.unhideAllApplications(_:))),
        .separator(),
        item("Encerrar Rabiscaí", #selector(NSApplication.terminate(_:)), "q"),
      ]),
      menu("Arquivo", [item("Fechar janela", #selector(NSWindow.performClose(_:)), "w")]),
      menu("Editar", [
        item("Desfazer", Selector(("undo:")), "z"),
        item("Refazer", Selector(("redo:")), "z", [.command, .shift]),
        .separator(),
        item("Recortar", #selector(NSText.cut(_:)), "x"),
        item("Copiar", #selector(NSText.copy(_:)), "c"),
        item("Colar", #selector(NSText.paste(_:)), "v"),
        item("Apagar", #selector(NSText.delete(_:))),
        item("Selecionar tudo", #selector(NSText.selectAll(_:)), "a"),
      ]),
      menu("Visualizar", [
        item("Recarregar", recarregar, "r", alvo: alvo),
        .separator(),
        item("Tela cheia", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
      ]),
      janela,
    ] {
      let topo = NSMenuItem()
      topo.submenu = submenu
      principal.addItem(topo)
    }
    NSApp.windowsMenu = janela
    return principal
  }

  private static func menu(_ titulo: String, _ itens: [NSMenuItem]) -> NSMenu {
    let menu = NSMenu(title: titulo)
    itens.forEach(menu.addItem)
    return menu
  }

  private static func item(_ titulo: String, _ acao: Selector, _ tecla: String = "",
                           _ modificadores: NSEvent.ModifierFlags = .command, alvo: AnyObject? = nil) -> NSMenuItem {
    let item = NSMenuItem(title: titulo, action: acao, keyEquivalent: tecla)
    item.keyEquivalentModifierMask = modificadores
    item.target = alvo
    return item
  }
}
