#!/usr/bin/env bash
# Cuts the reference stills of the owner's three OpenMarket Measure recordings.
#
#   cut-stills.sh [4.mp4 path or URL] [33.mp4 path or URL] [65.mp4 path or URL] [output folder]
#
# The defaults are the recordings' URLs and ../stills next to this script; pass '' to keep a
# default. A URL is downloaded to a temporary folder first. Every recording, downloaded or
# local, is checked against its sha256 before anything is cut. Needs ffmpeg (and curl for a
# URL); exits on its own.
set -euo pipefail

NAMES=(4 33 65)
URLS=(
  'http://185.189.58.147:9284/4.mp4'
  'http://185.189.58.147:9284/33.mp4'
  'http://185.189.58.147:9284/65.mp4'
)
SHA256S=(
  '3e568eb2eee3fee3d1c6dd2311af3e8bce1e56f371cc61b0e5dfc2c722a48818'
  'ac310032a6fa31de357f8ffdcf76ed181ecbd42e13f4a6ad52dee270e166cda2'
  'b7427fc2d60228a78da1dd94764d72d4fd79ca90918c26cab6381aa15227748c'
)

# One still per entry: <video>-<mmss>[-<ff>]-<slug>. <mmss> is the frame's time in that video
# and <ff> its frame number (00-29) within that second, left out for frame 00. A slug ending in
# -crop is a detail: its entry carries =<width>:<height>:<x>:<y>, in frame pixels.
STILLS=(
  4-0003-measure-tooltip
  4-0003-measure-tooltip-crop=360:70:0:510
  4-0004-06-placing-first-point
  4-0004-06-label-zero-crop=170:90:730:515
  4-0004-19-placing-box-following
  4-0005-09-move-cursor
  4-0005-09-move-cursor-crop=60:60:1123:415
  4-0006-15-label-flipped-at-right-edge
  4-0010-15-end-point-drag
  4-0017-cross-by-start-point
  4-0017-cross-by-start-point-crop=80:80:576:516
  4-0017-15-press-on-start-point
  4-0045-up-leftwards
  4-0055-15-down-leftwards
  33-0020-axis-band
  33-0020-label-down-crop=260:100:2524:808
  33-0020-price-axis-crop=150:620:3250:300
  33-0020-time-axis-band-crop=1560:50:1150:1224
  33-0109-01-before-cleared
  33-0109-02-cleared
  65-0008-12-flip-before
  65-0008-13-flip-after
  65-0009-15-finished-down
  65-0054-finished-up
  65-0054-label-up-crop=240:100:3040:146
  65-0054-start-point-crop=40:40:2175:683
  65-0054-end-point-crop=40:40:3036:177
  65-0054-price-axis-crop=150:620:3250:140
  65-0054-time-axis-band-crop=1100:50:2090:1224
)

videos=("${1:-${URLS[0]}}" "${2:-${URLS[1]}}" "${3:-${URLS[2]}}")
out=${4:-$(dirname "${BASH_SOURCE[0]}")/../stills}

tmp=$(mktemp -d)
trap 'rm -rf -- "${tmp:?}"' EXIT

for i in 0 1 2; do
  case ${videos[i]} in
    http://* | https://*)
      timeout 300 curl -fsSL -o "$tmp/${NAMES[i]}.mp4" "${videos[i]}"
      videos[i]="$tmp/${NAMES[i]}.mp4"
      ;;
  esac
  echo "${SHA256S[i]}  ${videos[i]}" | sha256sum --check --quiet
done

mkdir -p "$out"
for entry in "${STILLS[@]}"; do
  name=${entry%%=*}
  crop=
  if [[ $entry == *=* ]]; then crop=",crop=${entry#*=}"; fi
  case ${name%%-*} in
    4) video=${videos[0]} ;;
    33) video=${videos[1]} ;;
    65) video=${videos[2]} ;;
    *) echo "unknown recording: $name" >&2 && exit 1 ;;
  esac
  time=${name#*-}
  frame=$(((10#${time:0:2} * 60 + 10#${time:2:2}) * 30))
  if [[ ${time:4} =~ ^-([0-9]{2})- ]]; then frame=$((frame + 10#${BASH_REMATCH[1]})); fi
  # Frame n is shown at n/30 s. Seeking half a frame earlier lands on exactly that frame.
  seconds=$(awk -v n="$frame" 'BEGIN { printf "%.6f", (n > 0 ? (n - 0.5) / 30 : 0) }')
  # The videos carry no colour tags; they are read as BT.601, like the openmarket-video stills.
  # A crop comes after the conversion, so its pixels equal the same pixels of the full frame.
  timeout 60 ffmpeg -nostdin -v error -y -ss "$seconds" -i "$video" -map 0:v:0 -frames:v 1 \
    -vf "scale=in_color_matrix=bt601:flags=bicubic+accurate_rnd+full_chroma_int+bitexact,format=rgb24$crop" \
    -c:v png -compression_level 9 -pred mixed -map_metadata -1 -fflags +bitexact -flags:v +bitexact \
    -f image2 -update 1 "$out/$name.png"
done
echo "cut ${#STILLS[@]} stills into $out"
