#!/usr/bin/env bash
# Puts native-android/dm-icon.png on the generated Android project in ./android.
# The size and layout match Mage Player's icon, so the two look like a pair.
set -euo pipefail
icon="$(dirname "$0")/../native-android/dm-icon.png"
[ -f "$icon" ] || { echo "::error::Mage DM artwork missing at $icon"; exit 1; }
if ! command -v convert >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y imagemagick
fi
res=android/app/src/main/res
# Adaptive icons: a 108 dp layer, of which launchers show the central 72 dp and
# always keep a 66 dp circle. The artwork reaches almost 50% of its width from
# the centre, so it is drawn at 61% of the layer to stay inside that circle. The
# background continues the artwork's own edges outward, and the foreground edges
# are feathered, so no square shows around it on any launcher.
for spec in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  dir="$res/mipmap-${spec%:*}"
  size=${spec#*:}
  layer=$((size * 9 / 4))
  art=$((layer * 61 / 100))
  edge=$((art / 10))
  visible=$((layer * 72 / 108))
  mkdir -p "$dir"
  gap=$(((layer - art) / 2))
  convert "$icon" -strip -resize "${art}x${art}!" -virtual-pixel edge \
    -set option:distort:viewport "${layer}x${layer}-${gap}-${gap}" -distort SRT 0 +repage \
    -blur "0x$((layer / 24))" \
    "PNG24:$dir/ic_launcher_background.png"
  convert "$icon" -strip -resize "${art}x${art}" -alpha set \
    \( -size "${art}x${art}" xc:black -fill white \
       -draw "rectangle $edge,$edge $((art - edge)),$((art - edge))" \
       -blur "0x$((edge / 2))" -alpha off \) \
    -compose CopyOpacity -composite -compose over \
    -background none -gravity center -extent "${layer}x${layer}" \
    "PNG32:$dir/ic_launcher_foreground.png"
  # Android 7 and older use the flattened visible area.
  convert "$dir/ic_launcher_background.png" "$dir/ic_launcher_foreground.png" \
    -compose over -composite -gravity center -crop "${visible}x${visible}+0+0" +repage \
    -resize "${size}x${size}" "PNG24:$dir/ic_launcher.png"
  convert "$dir/ic_launcher.png" -alpha set \
    \( -size "${size}x${size}" xc:black -fill white \
       -draw "circle $((size / 2)),$((size / 2)) $((size / 2)),0" -alpha off \) \
    -compose CopyOpacity -composite "PNG32:$dir/ic_launcher_round.png"
done
adaptive="$res/mipmap-anydpi-v26"
mkdir -p "$adaptive"
cat > "$adaptive/ic_launcher.xml" <<'XML'
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@mipmap/ic_launcher_background" />
  <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
XML
cp "$adaptive/ic_launcher.xml" "$adaptive/ic_launcher_round.xml"
