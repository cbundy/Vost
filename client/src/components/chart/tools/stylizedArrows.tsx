/**
 * The Stylized marks of the Arrows family: ten Lucide shapes (https://lucide.dev, package lucide-static 1.65.0),
 * licence ISC (https://github.com/lucide-icons/lucide/blob/main/LICENSE), credited in docs/third-party-notices.md.
 * Each is SVG path data on a 24 by 24 grid, one path per shape, joined by "|", as in lib/iconSets/icons.ts. The
 * paths live here, not in that set, which loads only when the picker needs it: the toolbar draws these at once.
 */
import { iconPath } from '../../../lib/iconSets/glyphImages';
import { Svg } from '../../DrawingIcons';
import { iconMark, strokeIcon } from './iconMark';
import type { DrawingTool } from './types';

/** In the order of the reference's tiles; the comment is the Lucide name. */
export const STYLIZED_MARKS: readonly { id: string; label: string; data: string }[] = [
  { id: 'stylizedPulse', label: 'Pulse', data: 'M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2' }, // activity
  { id: 'stylizedWind', label: 'Wind', data: 'M12.8 19.6A2 2 0 1 0 14 16H2|M17.5 8a2.5 2.5 0 1 1 2 4H2|M9.8 4.4A2 2 0 1 1 11 8H2' }, // wind
  { id: 'stylizedFlame', label: 'Flame', data: 'M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4' }, // flame
  { id: 'stylizedFeather', label: 'Feather', data: 'M14.086 18.412A2 2 0 0112.67 19H5v-7.672a2 2 0 01.586-1.414L11.75 3.75a6 6 0 118.49 8.49z|M16 8 2 22|M17.488 15H9' }, // feather
  { id: 'stylizedWaves', label: 'Waves', data: 'M2 12q2.5 2 5 0t5 0 5 0 5 0|M2 19q2.5 2 5 0t5 0 5 0 5 0|M2 5q2.5 2 5 0t5 0 5 0 5 0' }, // waves
  { id: 'stylizedFork', label: 'Fork', data: 'M9 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z|M3 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z|M15 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z|M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9|M12 12v3' }, // git-fork
  { id: 'stylizedRoute', label: 'Route', data: 'M3 19a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z|M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15|M15 5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z' }, // route
  { id: 'stylizedBranch', label: 'Branch', data: 'M15 6a9 9 0 0 0-9 9V3|M15 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z|M3 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z' }, // git-branch
  { id: 'stylizedMerge', label: 'Merge', data: 'M15 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z|M3 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z|M6 21V9a9 9 0 0 0 9 9' }, // git-merge
  { id: 'stylizedTriangle', label: 'Triangle', data: 'M13.73 4a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z' }, // triangle
];

export const stylizedArrows: readonly DrawingTool[] = STYLIZED_MARKS.map(({ id, label, data }) => ({
  id,
  label,
  group: 'arrows',
  section: 'Stylized',
  tile: true,
  hoverPreview: true,
  icon: (
    <Svg>
      <path d={data.replaceAll('|', '')} />
    </Svg>
  ),
  ...iconMark({
    size: 40,
    colour: true,
    paint(ctx, size, view) {
      const path = iconPath(id, { data });
      if (path) strokeIcon(ctx, path, size, view.style.color);
    },
  }),
}));
