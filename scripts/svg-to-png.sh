#!/bin/sh
# Render an SVG to PNG with headless Chrome (for checking visuals). Usage: svg-to-png.sh in.svg out.png
set -e
in=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
W=$(grep -o 'width="[0-9.]*"' "$in" | head -1 | tr -dc 0-9.)
H=$(grep -o 'height="[0-9.]*"' "$in" | head -1 | tr -dc 0-9.)
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
  --screenshot="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")" --window-size="${W%.*},${H%.*}" "file://$in" >/dev/null 2>&1
