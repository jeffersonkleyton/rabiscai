#!/bin/sh
# Compila o Rabiscaí.app e instala em ~/Applications (ou em RABISCAI_DESTINO).
set -eu

mac=$(cd "$(dirname "$0")" && pwd)
raiz=$(dirname "$mac")
destino=${RABISCAI_DESTINO:-$HOME/Applications}
# O app sobe o servidor com o mesmo Node do terminal. Com nvm, ele só existe no shell interativo.
node=${RABISCAI_NODE:-$(command -v node || zsh -lic 'command -v node' 2>/dev/null | tail -n 1)}
[ -x "$node" ] || { echo "Não achei o Node. Rode com RABISCAI_NODE=/caminho/do/node." >&2; exit 1; }

obra=$(mktemp -d)
trap 'rm -rf "$obra"' EXIT
app="$obra/Rabiscaí.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

nice -n 10 swiftc -O "$mac/icone.swift" -o "$obra/icone"
"$obra/icone" "$obra/Rabiscai.iconset"
iconutil -c icns "$obra/Rabiscai.iconset" -o "$app/Contents/Resources/Rabiscai.icns"

nice -n 10 swiftc -O -target "$(uname -m)-apple-macos13.3" -framework WebKit "$mac"/Rabiscai/*.swift \
  -o "$app/Contents/MacOS/Rabiscai"
cp "$mac/Rabiscai/arquivos.js" "$app/Contents/Resources/"

versao=$(git -C "$raiz" rev-list --count HEAD 2>/dev/null || echo 1)
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>br.com.prismapps.rabiscai</string>
  <key>CFBundleName</key><string>Rabiscaí</string>
  <key>CFBundleDisplayName</key><string>Rabiscaí</string>
  <key>CFBundleExecutable</key><string>Rabiscai</string>
  <key>CFBundleIconFile</key><string>Rabiscai</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>$versao</string>
  <key>CFBundleDevelopmentRegion</key><string>pt-BR</string>
  <key>LSMinimumSystemVersion</key><string>13.3</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Desenhos, mapas e documentos rodando no seu Mac.</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>RabiscaiPasta</key><string>$raiz</string>
  <key>RabiscaiNode</key><string>$(dirname "$node")</string>
</dict>
</plist>
PLIST

codesign --force --sign - "$app"
mkdir -p "$destino"
rm -rf "$destino/Rabiscaí.app"
ditto "$app" "$destino/Rabiscaí.app"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$destino/Rabiscaí.app"
echo "Instalado em $destino/Rabiscaí.app"
