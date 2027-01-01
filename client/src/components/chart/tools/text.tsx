import { Svg } from '../../DrawingIcons';
import { EVERYWHERE, anchorSpan } from '../viewWindow';
import { NOTE_SIZE, layoutOf, textBoxTool, textSettings } from './textBox';
import type { DrawingTool } from './types';

/** Text keeps its original look (12 px, wrapped at 240 px) so notes saved before the Text tab hold still look the same. */
export const text: DrawingTool = {
  id: 'text',
  label: 'Text',
  group: 'text',
  section: 'Text and notes',
  icon: (
    <Svg>
      <path d="M5 6V5h14v1M12 5v14M9 19h6" />
    </Svg>
  ),
  anchors: 1,
  text: true,
  // The box runs right from its anchor; with wrapping off or a wide wrap it can be wider than the pane.
  timeSpan(anchors, style, { text: content, width }) {
    // No glyph is wider than the font size, so most texts are known to fit without measuring them.
    const fits = content.length * (style.size as number) <= width || layoutOf(content, style).width <= width;
    return fits ? anchorSpan(anchors) : EVERYWHERE;
  },
  settings: textSettings(NOTE_SIZE, true),
  ...textBoxTool(false),
};
