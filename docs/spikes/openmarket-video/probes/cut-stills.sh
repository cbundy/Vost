#!/usr/bin/env bash
# Cuts the reference stills of the OpenMarket feature video.
#
#   cut-stills.sh [video path or URL] [output folder]
#
# The defaults are the video's URL and ../stills next to this script. A local file is
# checked against the video's sha256 first. Needs ffmpeg; exits on its own.
set -euo pipefail

URL='http://185.189.58.147:9284/1.mp4'
SHA256='9b45002114ee289719e0466c527a8b1057a5b57cde4f1302e40ef58a2c4f521c'

video=${1:-$URL}
out=${2:-$(dirname "${BASH_SOURCE[0]}")/../stills}

# One still per name: <mmss>[-<ss>]-<slug>. <mmss> is the frame's time in the video and the
# optional <ss> is hundredths of a second after it.
STILLS=(
  0034-indicator-settings-source-tab
  0042-indicator-source-list
  0044-anchor-period-list
  0048-indicator-template-menu
  0100-help-popover-bands
  0104-indicator-settings-style-tab
  0110-indicator-settings-visibility-tab
  0114-visibility-intervals-list
  0126-cursor-flyout
  0150-indicator-browser-popular
  0202-indicator-browser-active-in-workspace
  0216-indicator-browser-new-tab
  0217-indicator-browser-paid-tab
  0218-indicator-browser-favorites-tab
  0224-command-palette-home
  0230-command-palette-search-tools
  0236-command-palette-tool-list
  0254-command-palette-shortcuts-and-community-scripts
  0256-command-palette-search-settings
  0310-command-palette-language-rows
  0312-command-palette-chart-toggles
  0328-settings-performance
  0330-settings-account-profile
  0334-settings-account-security
  0342-settings-billing
  0344-settings-connections
  0348-settings-referrals
  0350-appearance-dialog-dark
  0356-appearance-dialog-gray
  0400-appearance-dialog-light
  0404-appearance-dialog-cream
  0408-chart-cream-terracotta
  0412-dock-tabs-menu
  0416-profile-menu
  0420-color-theme-menu
  0426-chart-cream-volt
  0432-chart-cream-seoul
  0440-chart-cream-shanghai
  0446-chart-cream-classic
  0454-chart-cream-sourgum
  0504-chart-cream-carbon
  0510-chart-cream-quartz
  0514-mode-menu
  0518-chart-light-quartz
  0522-interval-picker
  0528-chart-tape-seconds
  0534-tape-settings
  0556-symbol-search-all
  0558-heatmap-dom-and-order-book
  0600-dom-row-tooltip
  0612-dom-order-size-menu
  0624-trade-settings-top
  0634-trade-settings-fill-sound-list
  0652-trade-settings-bottom
  0710-dom-prints-column
  0718-dom-settings
  0730-dom-ladder-theme
  0746-custom-interval-minute
  0752-custom-interval-range
  0756-chart-type-menu
  0758-chart-hollow-candles
  0803-chart-heikin-ashi
  0806-chart-volume-bars
  0812-chart-gray-quartz
  0840-footprint-slow-network-popover
  0854-footprint-settings-general
  0856-footprint-unit-list
  0900-footprint-settings-big-trades
  0908-footprint-stats-rows
  0912-footprint-display-mode-list
  0924-help-popover-stats-rows
  0952-help-popover-display-mode
  1002-footprint-settings-profile-tab
  1040-footprint-profile-auctions-and-rows
  1100-footprint-settings-imbalance-tab
  1120-cluster-search
  1126-cluster-search-condition-type-list
  1132-cluster-search-condition-groups
  1144-cluster-search-no-conditions
  1146-cluster-search-scanning
  1148-cluster-search-results
  1210-cluster-search-presets
  1218-chart-dark
  1238-symbol-search-query
  1250-tpo-chart
  1300-tpo-letters
  1310-tpo-settings-general-tab
  1322-tpo-settings-color-tab
  1324-tpo-color-scheme-list
  1328-tpo-color-level-lines
  1331-tpo-settings-profile-tab
  1332-tpo-settings-style-tab
  1333-tpo-settings-visibility-tab
  1334-tpo-settings-volume-tab
  1354-legend-interval-list
  1420-options-levels
  1424-options-levels-list
  1427-options-levels-list
  1436-chart-slots-full-dialog
  1448-options-flow
  1454-options-chart-hint
  1457-options-volatility
  1506-panels-menu
  1512-news-panel-empty
  1518-script-editor-new-indicator
  1524-script-editor-template-list
  1535-script-editor-templates-options-huds
  1542-25-script-editor-templates-volatility
  1543-25-script-editor-skew-history-popover
  1548-75-script-editor-templates-volatility-regime
  1600-script-editor-code
  1626-script-error-popover
  1636-script-editor-console-errors
  1648-alerts-list
  1652-add-alert-on-menu
  1654-create-alert
  1658-alert-condition-list
  1708-alert-trigger-menu
  1710-alert-expiration-menu
  1716-alert-webhook
  1720-alert-sounds-classic
  1728-alert-sounds-anime
  1738-alert-message-insert-menu
  1750-options-chain
  1754-layout-picker
  1758-layout-picker-sync-and-look
  1822-two-chart-split
  1834-lines-flyout
  1840-fib-and-gann-flyout
  1844-patterns-flyout
  1854-shapes-flyout
  1900-text-and-notes-flyout
  1904-measure-down
  1908-measure-up
  1924-drawing-options-menu
  1936-remove-menu
  1942-drawing-tool-search
  1954-brush-strokes
  2008-highlighter-strokes
  2022-path-being-drawn
  2028-floating-toolbar
  2048-floating-toolbar-more-menu
  2050-path-dialog-style-tab
  2052-path-dialog-position-tab
  2054-path-dialog-show-on-tab
  2056-objects-panel
  2058-object-properties-panel
  2104-symbol-search-compact
  2110-layouts-menu
  2122-templates-dialog
  2130-symbol-search-crypto
  2132-symbol-search-commodities
)

case $video in
  http://* | https://*) ;;
  *) echo "$SHA256  $video" | sha256sum --check --quiet ;;
esac

mkdir -p "$out"
for name in "${STILLS[@]}"; do
  seconds=$((10#${name:0:2} * 60 + 10#${name:2:2}))
  if [[ ${name:4} =~ ^-([0-9]{2})- ]]; then seconds+=.${BASH_REMATCH[1]}; fi
  # The video carries no colour tags; its flat areas match the site's style sheet values
  # when read as BT.601.
  timeout 60 ffmpeg -nostdin -v error -y -ss "$seconds" -i "$video" -map 0:v:0 -frames:v 1 \
    -vf 'scale=in_color_matrix=bt601:flags=bicubic+accurate_rnd+full_chroma_int+bitexact,format=rgb24' \
    -c:v png -compression_level 9 -pred mixed -map_metadata -1 -fflags +bitexact -flags:v +bitexact \
    -f image2 -update 1 "$out/$name.png"
done
echo "cut ${#STILLS[@]} stills into $out"
