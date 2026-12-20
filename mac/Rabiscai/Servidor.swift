import Foundation

/// Onde o servidor mora nesta máquina. O `construir.sh` grava os caminhos no Info.plist.
struct Instalacao {
  let nuvem: URL
  let node: URL
  var registro: URL { nuvem.appendingPathComponent(".cloudflare/dev.log") }

  static func doPacote() -> Instalacao? {
    let info = Bundle.main.infoDictionary ?? [:]
    guard let pasta = info["RabiscaiPasta"] as? String, let node = info["RabiscaiNode"] as? String else { return nil }
    return Instalacao(nuvem: URL(fileURLWithPath: pasta).appendingPathComponent("nuvem"), node: URL(fileURLWithPath: node))
  }
}

enum Servidor {
  static func saude(_ resposta: @escaping (Bool) -> Void) {
    var pedido = URLRequest(url: Endereco.saude, timeoutInterval: 2)
    pedido.cachePolicy = .reloadIgnoringLocalCacheData
    URLSession.shared.dataTask(with: pedido) { _, res, _ in
      let ok = (res as? HTTPURLResponse)?.statusCode == 200
      DispatchQueue.main.async { resposta(ok) }
    }.resume()
  }

  /// Sobe `npm run dev` numa sessão própria, como no terminal. Fechar o app não derruba o servidor.
  static func ligar(_ instalacao: Instalacao, aoSair: @escaping () -> Void) throws {
    let gerenciador = FileManager.default
    guard gerenciador.isExecutableFile(atPath: instalacao.node.appendingPathComponent("npm").path) else {
      throw Falha("Não achei o Node em \(instalacao.node.path). Rode mac/construir.sh de novo.")
    }
    try gerenciador.createDirectory(at: instalacao.registro.deletingLastPathComponent(), withIntermediateDirectories: true)
    if !gerenciador.fileExists(atPath: instalacao.registro.path) {
      gerenciador.createFile(atPath: instalacao.registro.path, contents: nil)
    }
    let registro = try FileHandle(forWritingTo: instalacao.registro)
    registro.seekToEndOfFile()

    let processo = Process()
    processo.executableURL = URL(fileURLWithPath: "/usr/bin/perl")
    processo.arguments = ["-MPOSIX", "-e", "POSIX::setsid(); exec @ARGV", "npm", "run", "dev"]
    processo.currentDirectoryURL = instalacao.nuvem
    var ambiente = ProcessInfo.processInfo.environment
    ambiente["PATH"] = [instalacao.node.path, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
      .joined(separator: ":")
    processo.environment = ambiente
    processo.standardInput = FileHandle.nullDevice
    processo.standardOutput = registro
    processo.standardError = registro
    processo.terminationHandler = { _ in DispatchQueue.main.async(execute: aoSair) }
    try processo.run()
    try? registro.close()
  }
}

struct Falha: LocalizedError {
  let errorDescription: String?
  init(_ texto: String) { errorDescription = texto }
}
