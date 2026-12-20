#!/bin/sh
# Usa a 4330 ativa e a porta 4338 livre. Não inicia nem encerra o servidor.
set -eu
mac=$(cd "$(dirname "$0")" && pwd)
obra=$(mktemp -d)
trap 'rm -rf "$obra"' EXIT
app="$obra/Verificação.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$mac/verificar.swift" "$obra/main.swift"
nice -n 10 swiftc -D VERIFICACAO -target "$(uname -m)-apple-macos13.3" -framework WebKit "$obra/main.swift" \
  "$mac/Rabiscai/Ponte.swift" "$mac/Rabiscai/Navegador.swift" "$mac/Rabiscai/Servidor.swift" "$mac/Rabiscai/Menus.swift" -o "$app/Contents/MacOS/verificar"
cp "$mac/Rabiscai/arquivos.js" "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>LSBackgroundOnly</key><true/>
  <key>CFBundleIdentifier</key><string>br.com.prismapps.rabiscai.verificacao</string>
  <key>CFBundleExecutable</key><string>verificar</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
codesign --force --sign - "$app" 2>/dev/null
nice -n 10 "$app/Contents/MacOS/verificar"
