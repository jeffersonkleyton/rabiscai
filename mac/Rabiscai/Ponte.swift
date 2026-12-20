import Foundation
import Network

/// Os dois endereços em jogo. A janela só conversa com a ponte; a ponte só conversa com o servidor.
enum Endereco {
  static let servidor = "127.0.0.1:4330"
  static let ponte = "127.0.0.1:\(portaPonte)"
  static let portaServidor = 4330
  #if VERIFICACAO
  static let portaPonte = 4338
  #else
  static let portaPonte = 4337
  #endif
  static let app = URL(string: "http://" + ponte + "/")!
  static let saude = URL(string: "http://" + servidor + "/healthz")!
}

/// O cabeçalho de um pedido ou resposta HTTP/1.1, lido como bytes latin-1 para nunca perder um byte.
struct Cabecalho {
  var inicio: String
  var campos: [(nome: String, valor: String)]

  init?(_ texto: String) {
    var linhas = texto.components(separatedBy: "\r\n")
    guard !linhas.isEmpty, !linhas[0].isEmpty else { return nil }
    inicio = linhas.removeFirst()
    campos = linhas.compactMap { linha in
      guard let doisPontos = linha.firstIndex(of: ":") else { return nil }
      return (String(linha[..<doisPontos]), linha[linha.index(after: doisPontos)...].trimmingCharacters(in: .whitespaces))
    }
  }

  func valor(_ nome: String) -> String? {
    campos.first { $0.nome.caseInsensitiveCompare(nome) == .orderedSame }?.valor
  }

  var dados: Data {
    let texto = ([inicio] + campos.map { $0.nome + ": " + $0.valor }).joined(separator: "\r\n") + "\r\n\r\n"
    return texto.data(using: .isoLatin1)!
  }

  fileprivate mutating func trocar(_ mudar: (String, String) -> String?) {
    campos = campos.compactMap { campo in mudar(campo.nome.lowercased(), campo.valor).map { (campo.nome, $0) } }
  }

  /// Sem WebSocket, cada conexão leva um pedido só. Assim a ponte não precisa entender corpo nem chunked.
  fileprivate mutating func fecharAoFim(_ fechar: Bool) {
    guard fechar else { return }
    trocar { nome, valor in ["connection", "keep-alive", "proxy-connection"].contains(nome) ? nil : valor }
    campos.append(("Connection", "close"))
  }
}

/// O WebKit recusa cookie `Secure` em http://127.0.0.1 e o servidor só aceita `__Host-fluxos`.
/// A ponte troca o nome e os atributos desse cookie e leva origem e endereço de um lado para o outro.
enum Traducao {
  static let cookieServidor = "__Host-fluxos"
  static let cookieApp = "rabiscai-sessao"
  // O cookie do servidor some quando o navegador fecha. No app ele fica, e o servidor continua decidindo
  // quando a sessão expira.
  static let duracao = 30 * 24 * 60 * 60

  static func pedido(_ c: Cabecalho) -> Cabecalho {
    var c = c
    let fechar = c.valor("Upgrade") == nil
    c.trocar { nome, valor in
      switch nome {
      case "host": Endereco.servidor
      case "origin": valor == "http://" + Endereco.ponte ? "http://" + Endereco.servidor : valor
      case "referer": trocarInicio(valor, "http://" + Endereco.ponte, "http://" + Endereco.servidor)
      case "cookie": valor.components(separatedBy: "; ").map { trocarInicio($0, cookieApp + "=", cookieServidor + "=") }
        .joined(separator: "; ")
      default: valor
      }
    }
    c.fecharAoFim(fechar)
    return c
  }

  static func resposta(_ c: Cabecalho, websocket: Bool) -> Cabecalho {
    var c = c
    c.trocar { nome, valor in
      switch nome {
      case "set-cookie" where valor.hasPrefix(cookieServidor + "="):
        let segredo = valor.dropFirst(cookieServidor.count + 1).prefix { $0 != ";" }
        return "\(cookieApp)=\(segredo); Path=/; HttpOnly; SameSite=Lax; Max-Age=\(duracao)"
      case "location": return trocarInicio(valor, "http://" + Endereco.servidor, "http://" + Endereco.ponte)
      default: return valor
      }
    }
    c.fecharAoFim(!websocket)
    return c
  }

  private static func trocarInicio(_ texto: String, _ de: String, _ para: String) -> String {
    texto.hasPrefix(de) ? para + texto.dropFirst(de.count) : texto
  }
}

/// Escuta só em 127.0.0.1:4337 e repassa cada conexão para o servidor em 4330.
final class Ponte {
  private let ouvinte: NWListener
  private let fila = DispatchQueue(label: "rabiscai.ponte")

  init() throws {
    let parametros = NWParameters.tcp
    parametros.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(integerLiteral: UInt16(Endereco.portaPonte)))
    parametros.allowLocalEndpointReuse = true
    ouvinte = try NWListener(using: parametros)
  }

  func abrir(_ pronto: @escaping (Error?) -> Void) {
    ouvinte.stateUpdateHandler = { estado in
      switch estado {
      case .ready: DispatchQueue.main.async { pronto(nil) }
      case .failed(let erro): DispatchQueue.main.async { pronto(erro) }
      default: break
      }
    }
    ouvinte.newConnectionHandler = { [fila] cliente in Travessia(cliente: cliente, fila: fila).comecar() }
    ouvinte.start(queue: fila)
  }
}

/// Uma conexão da janela até o servidor. Lê e traduz os dois cabeçalhos; o resto passa byte a byte.
private final class Travessia {
  private let cliente: NWConnection
  private let servidor: NWConnection
  private let fila: DispatchQueue
  private var respondeu = false
  private var encerrada = false

  init(cliente: NWConnection, fila: DispatchQueue) {
    self.cliente = cliente
    self.fila = fila
    servidor = NWConnection(host: "127.0.0.1", port: NWEndpoint.Port(integerLiteral: UInt16(Endereco.portaServidor)), using: .tcp)
  }

  func comecar() {
    cliente.start(queue: fila)
    lerCabecalho(de: cliente) { [self] texto, resto in
      guard let pedido = Cabecalho(texto) else { return encerrar() }
      // Outro nome apontando para 127.0.0.1 (DNS rebinding) não passa daqui.
      guard pedido.valor("Host") == Endereco.ponte else { return falhar("421 Misdirected Request") }
      servidor.stateUpdateHandler = { [self] estado in
        switch estado {
        case .waiting, .failed: falhar("502 Bad Gateway")
        default: break
        }
      }
      servidor.start(queue: fila)
      servidor.send(content: Traducao.pedido(pedido).dados + resto, completion: .contentProcessed { [self] erro in
        if erro != nil { return falhar("502 Bad Gateway") }
        bombear(de: cliente, para: servidor)
        lerCabecalho(de: servidor) { [self] texto, resto in
          guard let resposta = Cabecalho(texto) else { return encerrar() }
          respondeu = true
          let websocket = resposta.inicio.contains(" 101 ")
          cliente.send(content: Traducao.resposta(resposta, websocket: websocket).dados + resto,
                       completion: .contentProcessed { [self] _ in bombear(de: servidor, para: cliente) })
        }
      })
    }
  }

  private func lerCabecalho(de conexao: NWConnection, acumulado: Data = Data(), _ pronto: @escaping (String, Data) -> Void) {
    conexao.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [self] dados, _, fim, erro in
      var tudo = acumulado
      if let dados { tudo.append(dados) }
      if let fimDoCabecalho = tudo.range(of: Data("\r\n\r\n".utf8)) {
        let texto = String(data: tudo[..<fimDoCabecalho.lowerBound], encoding: .isoLatin1) ?? ""
        pronto(texto, Data(tudo[fimDoCabecalho.upperBound...]))
      } else if fim || erro != nil || tudo.count > 65_536 {
        encerrar()
      } else {
        lerCabecalho(de: conexao, acumulado: tudo, pronto)
      }
    }
  }

  private func bombear(de origem: NWConnection, para destino: NWConnection) {
    origem.receive(minimumIncompleteLength: 1, maximumLength: 262_144) { [self] dados, _, fim, erro in
      guard let dados, !dados.isEmpty else {
        return fim || erro != nil ? encerrar() : bombear(de: origem, para: destino)
      }
      destino.send(content: dados, completion: .contentProcessed { [self] erroEnvio in
        if erroEnvio != nil || fim { encerrar() } else { bombear(de: origem, para: destino) }
      })
    }
  }

  private func falhar(_ status: String) {
    guard !respondeu else { return encerrar() }
    respondeu = true
    let corpo = Data("O servidor do Rabiscaí não respondeu. Use ⌘R para tentar de novo.".utf8)
    let cabecalho = "HTTP/1.1 \(status)\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: \(corpo.count)\r\nConnection: close\r\n\r\n"
    cliente.send(content: Data(cabecalho.utf8) + corpo, completion: .contentProcessed { [self] _ in encerrar() })
  }

  /// Fecha os dois lados depois de entregar o que já foi enviado.
  private func encerrar() {
    guard !encerrada else { return }
    encerrada = true
    servidor.stateUpdateHandler = nil
    servidor.cancel()
    cliente.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { [cliente] _ in
      cliente.cancel()
    })
  }
}
