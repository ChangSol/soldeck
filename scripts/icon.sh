#!/bin/sh
# assets/icon.svg 로 앱 아이콘(assets/icon.icns)을 만든다. macOS 기본 도구(sips, iconutil)만 쓴다: sh scripts/icon.sh
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
set_dir="$work/icon.iconset"
mkdir "$set_dir"
sips -s format png "$root/assets/icon.svg" --out "$work/1024.png" >/dev/null
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$work/1024.png" --out "$set_dir/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$work/1024.png" --out "$set_dir/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$set_dir" -o "$root/assets/icon.icns"
rm -r "$work"
echo "built: $root/assets/icon.icns"
