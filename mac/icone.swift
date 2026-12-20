// Desenha o ícone do app a partir da marca do favicon (index.html) e grava um .iconset.
// Uso: icone <pasta.iconset>
import AppKit

let pasta = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)

func cor(_ hex: UInt32) -> CGColor {
  CGColor(srgbRed: CGFloat(hex >> 16 & 0xff) / 255, green: CGFloat(hex >> 8 & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
}

func desenhar(_ lado: Int) -> Data {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: lado, pixelsHigh: lado, bitsPerSample: 8, samplesPerPixel: 4,
                             hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  let g = NSGraphicsContext(bitmapImageRep: rep)!.cgContext
  let s = CGFloat(lado) / 1024
  g.scaleBy(x: s, y: s)
  // Coordenadas do SVG: y cresce para baixo.
  g.translateBy(x: 0, y: 1024)
  g.scaleBy(x: 1, y: -1)

  // A placa segue a grade de ícones do macOS: 824 pontos com cantos de 185.
  let placa = CGPath(roundedRect: CGRect(x: 100, y: 100, width: 824, height: 824), cornerWidth: 185, cornerHeight: 185, transform: nil)
  g.saveGState()
  g.setShadow(offset: CGSize(width: 0, height: 10), blur: 28, color: CGColor(gray: 0, alpha: 0.28))
  g.addPath(placa)
  g.setFillColor(cor(0xFBF9FF))
  g.fillPath()
  g.restoreGState()
  g.saveGState()
  g.addPath(placa)
  g.clip()
  let degrade = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: [cor(0xFFFFFF), cor(0xEFEAFC)] as CFArray,
                           locations: [0, 1])!
  g.drawLinearGradient(degrade, start: CGPoint(x: 512, y: 100), end: CGPoint(x: 512, y: 924), options: [])
  g.restoreGState()

  // A marca ocupa a caixa 3..28 do viewBox 32 e fica centrada na placa.
  let escala: CGFloat = 21
  g.translateBy(x: 512 - 15.5 * escala, y: 512 - 15.5 * escala)
  g.scaleBy(x: escala, y: escala)
  g.addPath(CGPath(roundedRect: CGRect(x: 3, y: 3, width: 12, height: 9), cornerWidth: 2, cornerHeight: 2, transform: nil))
  g.setFillColor(cor(0xB6A2EF))
  g.fillPath()
  g.move(to: CGPoint(x: 16, y: 22))
  g.addLines(between: [CGPoint(x: 16, y: 22), CGPoint(x: 22, y: 16), CGPoint(x: 28, y: 22), CGPoint(x: 22, y: 28)])
  g.closePath()
  g.setFillColor(cor(0x86CFA2))
  g.fillPath()
  g.addLines(between: [CGPoint(x: 9, y: 12), CGPoint(x: 9, y: 22), CGPoint(x: 16, y: 22)])
  g.setStrokeColor(cor(0x5B6478))
  g.setLineWidth(2)
  g.strokePath()
  return rep.representation(using: .png, properties: [:])!
}

for base in [16, 32, 128, 256, 512] {
  try desenhar(base).write(to: pasta.appendingPathComponent("icon_\(base)x\(base).png"))
  try desenhar(base * 2).write(to: pasta.appendingPathComponent("icon_\(base)x\(base)@2x.png"))
}
