import { Svg } from '../../DrawingIcons';
import { patternTool } from './patternTool';
import { XABCD } from '../../../lib/geometry/patterns';

/** XABCD pattern: five points X A B C D with two filled triangles and four ratio lines. */
export const xabcdPattern = patternTool({
  id: 'xabcdPattern',
  label: 'XABCD Pattern',
  spec: XABCD,
  icon: (
    <Svg>
      <polyline points="2,19 8,5 12,13 16,5 22,19" />
    </Svg>
  ),
});
