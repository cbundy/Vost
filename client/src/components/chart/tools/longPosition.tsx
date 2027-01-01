import { Svg } from '../../DrawingIcons';
import { positionTool } from './positionTool';

export const longPosition = positionTool(
  'long',
  'longPosition',
  'Long Position',
  <Svg>
    <path d="M6 4h12v8H6z" fill="currentColor" fillOpacity="0.2" stroke="none" />
    <rect x="5" y="3" width="15" height="18" rx="2.5" />
    <path d="M2 12h18" />
  </Svg>,
);
