import type { Drawing } from '../../../lib/drawings';
import { glyphImage, iconPath } from '../../../lib/iconSets/glyphImages';
import { lookupGlyph, type GlyphKind } from '../../../lib/iconSets';
import { theme } from '../../../lib/theme';
import { Svg } from '../../DrawingIcons';
import { iconMark, strokeIcon } from './iconMark';
import type { DrawingTool } from './types';

/** Default side in pixels: an icon or emoji is small, a sticker large. */
const DEFAULT_SIZE: Record<GlyphKind, number> = { icon: 40, emoji: 40, sticker: 80 };

/** A stored glyph that is not a non-empty string is dropped; an id the set does not have is kept (it draws a placeholder). */
function validate(d: Drawing): Drawing | null {
  return typeof d.glyph === 'string' && d.glyph.length > 0 ? d : null;
}

/** The dashed box with a question mark: a glyph still loading, or one whose id the set does not have. */
function placeholder(ctx: CanvasRenderingContext2D, size: number, mark: boolean): void {
  const h = size / 2;
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.muted;
  ctx.strokeRect(-h, -h, size, size);
  ctx.setLineDash([]);
  if (!mark) return;
  ctx.font = `${Math.max(8, Math.round(size * 0.6))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.muted;
  ctx.fillText('?', 0, 0);
}

/** One of the three glyph tools. They differ in the set they draw from, the rail icon, the default size and the icons' colour. */
function glyphTool(kind: GlyphKind, label: string, icon: DrawingTool['icon']): DrawingTool {
  return {
    id: kind,
    label,
    group: 'text',
    section: 'Content',
    icon,
    glyph: true,
    validate,
    ...iconMark({
      size: DEFAULT_SIZE[kind],
      colour: kind === 'icon',
      paint(ctx, size, view) {
        const found = lookupGlyph(kind, view.glyph);
        if (found.state === 'ready' && kind === 'icon') {
          const path = iconPath(`${kind}:${view.glyph}`, found.entry);
          if (path) strokeIcon(ctx, path, size, view.style.color);
          else placeholder(ctx, size, true);
        } else if (found.state === 'ready') {
          const img = glyphImage(`${kind}:${view.glyph}`, found.entry);
          if (img) ctx.drawImage(img, -size / 2, -size / 2, size, size);
          else placeholder(ctx, size, false);
        } else placeholder(ctx, size, found.state === 'missing');
      },
    }),
  };
}

export const icon = glyphTool(
  'icon',
  'Icons',
  <Svg>
    <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
  </Svg>,
);

export const emoji = glyphTool(
  'emoji',
  'Emoji',
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
  </Svg>,
);

export const sticker = glyphTool(
  'sticker',
  'Stickers',
  <Svg>
    <path d="M15 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8l6-6V5a2 2 0 0 0-2-2zM14 21v-4a2 2 0 0 1 2-2h4" />
  </Svg>,
);

export const glyphTools: readonly DrawingTool[] = [emoji, icon, sticker];
