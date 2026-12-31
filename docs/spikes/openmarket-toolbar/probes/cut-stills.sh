#!/usr/bin/env bash
# Cuts the reference stills of the owner's OpenMarket toolbar recording.
#
#   cut-stills.sh [video path or URL] [output folder]
#
# The defaults are the recording's URL and ../stills next to this script. A local file is
# checked against the recording's sha256 first. Needs ffmpeg; exits on its own.
set -euo pipefail

URL='https://github.com/user-attachments/assets/14d3efd3-f9dc-445d-a94a-37420fed442b'
SHA256='1ba2d655b72b0bdf2fe6db1152eb29a60e9b34596205205f153fd792c53589b0'

video=${1:-$URL}
out=${2:-$(dirname "${BASH_SOURCE[0]}")/../stills}

# One still per name: <mmss>[-<ff>]-<slug>. <mmss> is the frame's time in the video and <ff>
# its frame number (00-29) within that second, left out for frame 00.
STILLS=(
  0000-rail-at-rest
  0001-19-delete-tooltip-in-before
  0001-20-delete-tooltip-in-1
  0001-21-delete-tooltip-in-2
  0001-22-delete-tooltip-in-settled
  0002-10-delete-tooltip
  0003-25-remove-menu
  0004-15-remove-menu-row-hover
  0006-10-drawing-options-tooltip
  0006-14-tooltip-out-before
  0006-15-tooltip-out-1
  0006-16-tooltip-out-gone
  0007-04-menu-in-before
  0007-05-menu-in-1
  0007-07-menu-in-2
  0007-08-menu-in-settled
  0008-drawing-options-menu
  0008-15-hide-indicators-tooltip
  0010-hide-indicators-flyout
  0012-15-indicators-hidden-toggle
  0023-15-lock-tooltip
  0026-brush-tooltip
  0028-15-brush-selected
  0034-text-hover-chevron-tooltip
  0036-unlock-tooltip
  0037-stay-in-drawing-mode-tooltip
  0038-10-magnet-off-tooltip
  0039-weak-magnet-tooltip
  0040-magnet-chevron-hover
  0040-15-magnet-menu
  0046-15-magnet-menu-row-hover
  0049-strong-magnet-tooltip
  0050-measure-tooltip
  0055-text-flyout
  0057-arrow-marker-tooltip
  0058-05-arrows-flyout
  0059-15-rectangle-selected-tooltip
  0102-shapes-flyout
  0105-25-rectangle-tooltip
  0113-brush-flyout
  0115-long-position-tooltip
  0116-05-forecasting-flyout
  0116-15-forecasting-row-hover
  0123-10-xabcd-pattern-tooltip
  0124-15-patterns-flyout
  0129-20-fib-and-gann-flyout
  0131-22-flyout-in-before
  0131-23-flyout-in-1
  0131-24-flyout-in-2
  0131-27-flyout-in-settled
  0132-20-lines-flyout
  0133-28-flyout-out-before
  0133-29-flyout-out-1
  0134-flyout-out-2
  0134-01-flyout-out-gone
  0136-10-cursor-flyout
  0137-20-search-tools-tooltip
  0138-25-search-tools-panel
)

case $video in
  http://* | https://*) ;;
  *) echo "$SHA256  $video" | sha256sum --check --quiet ;;
esac

mkdir -p "$out"
for name in "${STILLS[@]}"; do
  frame=$(((10#${name:0:2} * 60 + 10#${name:2:2}) * 30))
  if [[ ${name:4} =~ ^-([0-9]{2})- ]]; then frame=$((frame + 10#${BASH_REMATCH[1]})); fi
  # Frame n is shown at n/30 s. Seeking half a frame earlier lands on exactly that frame.
  seconds=$(awk -v n="$frame" 'BEGIN { printf "%.6f", (n > 0 ? (n - 0.5) / 30 : 0) }')
  # The video carries no colour tags; it is read as BT.601, like the openmarket-video stills.
  timeout 60 ffmpeg -nostdin -v error -y -ss "$seconds" -i "$video" -map 0:v:0 -frames:v 1 \
    -vf 'scale=in_color_matrix=bt601:flags=bicubic+accurate_rnd+full_chroma_int+bitexact,format=rgb24' \
    -c:v png -compression_level 9 -pred mixed -map_metadata -1 -fflags +bitexact -flags:v +bitexact \
    -f image2 -update 1 "$out/$name.png"
done
echo "cut ${#STILLS[@]} stills into $out"
