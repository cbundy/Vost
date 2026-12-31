import type { ReactNode } from 'react';

export function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const CursorIcon = () => (
  <Svg>
    <path d="M5 3l14 7-6 2-2 6z" />
  </Svg>
);

export const MagnetIcon = ({ mark, filled = false }: { mark?: 'weak' | 'strong'; filled?: boolean }) => (
  <Svg>
    {/* with a mark the magnet shrinks to leave the corner to the letter; the wider stroke keeps the line's weight */}
    <g transform={mark ? 'scale(0.75)' : undefined} strokeWidth={mark ? 2.6 : 2}>
      <path d="M5 21V10a7 7 0 0 1 14 0v11h-4V10a3 3 0 0 0-6 0v11z" fill={filled ? 'currentColor' : 'none'} />
      <path d="M5 17h4M15 17h4" />
    </g>
    {mark && (
      <text x="24" y="23" textAnchor="end" fontSize="10" fontWeight="700" fill="currentColor" stroke="none" data-testid="magnet-mark">
        {mark === 'weak' ? 'W' : 'S'}
      </text>
    )}
  </Svg>
);

export const LockIcon = () => (
  <Svg>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </Svg>
);

/** A pencil with a small lock: the tool stays picked. */
export const StayIcon = () => (
  <Svg>
    <path d="M3 21l1-5L15.5 4.5a2.1 2.1 0 0 1 3 3L7 19z" />
    <rect x="13" y="16" width="8" height="6" rx="1" />
    <path d="M15 16v-1a2 2 0 0 1 4 0v1" />
  </Svg>
);

export const SlidersIcon = () => (
  <Svg>
    <path d="M21 5h-7M10 5H3M21 12h-9M8 12H3M21 19h-5M12 19H3M14 3v4M8 10v4M16 17v4" />
  </Svg>
);

export const EyeIcon = () => (
  <Svg>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const EyeOffIcon = () => (
  <Svg>
    <path d="M9.9 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.1 6.1A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4-.8" />
    <path d="M3 3l18 18" />
  </Svg>
);

export const TrashIcon = () => (
  <Svg>
    <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6" />
  </Svg>
);

export const PencilIcon = () => (
  <Svg>
    <path d="M4 20l1-4L16 5l3 3L8 19z" />
    <path d="M14 7l3 3" />
  </Svg>
);

export const CrossIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="10" />
    <path d="M22 12h-4M6 12H2M12 6V2M12 22v-4" />
  </Svg>
);

export const DotIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="3" fill="currentColor" />
  </Svg>
);

export const EraserIcon = () => (
  <Svg>
    <path d="M7 21h12M5 15l9-9a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-7 7H9z" />
    <path d="M9 11l6 6" />
  </Svg>
);

export const StarIcon = ({ filled = false }: { filled?: boolean }) => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
  </svg>
);

export const ChevronRightIcon = () => (
  <svg width={8} height={8} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 4l8 8-8 8" />
  </svg>
);

/** The glyph of the rail's hover chevron: 4 by 8, drawn at its own size. */
export const RailChevronIcon = () => (
  <svg width={4} height={8} viewBox="0 0 4 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" overflow="visible">
    <path d="M0 0l4 4-4 4" />
  </svg>
);

export const ChevronDownIcon = () => (
  <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 8l8 8 8-8" />
  </svg>
);

export const GripIcon = () => (
  <svg width={10} height={14} viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
    <circle cx="3" cy="3" r="1.2" />
    <circle cx="7" cy="3" r="1.2" />
    <circle cx="3" cy="7" r="1.2" />
    <circle cx="7" cy="7" r="1.2" />
    <circle cx="3" cy="11" r="1.2" />
    <circle cx="7" cy="11" r="1.2" />
  </svg>
);

export const UnlockIcon = () => (
  <Svg>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 9.9-1" />
  </Svg>
);

export const MinusIcon = () => (
  <Svg>
    <path d="M6 12h12" />
  </Svg>
);

export const PlusIcon = () => (
  <Svg>
    <path d="M12 6v12M6 12h12" />
  </Svg>
);

export const WidthIcon = () => (
  <Svg>
    <path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4" />
  </Svg>
);

/** The style template button: saved defaults. */
export const TemplateIcon = () => (
  <Svg>
    <rect x="4" y="4" width="16" height="6" rx="1.5" />
    <rect x="4" y="14" width="7" height="6" rx="1.5" />
    <rect x="15" y="14" width="5" height="6" rx="1.5" />
  </Svg>
);

export const GearIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="3" />
    <path d="M10.3 3h3.4l.5 2.4 2 1.2 2.3-.8 1.7 3-1.8 1.6v2.4l1.8 1.6-1.7 3-2.3-.8-2 1.2-.5 2.4h-3.4l-.5-2.4-2-1.2-2.3.8-1.7-3 1.8-1.6v-2.4L3.8 8.8l1.7-3 2.3.8 2-1.2z" />
  </Svg>
);

export const MoreIcon = () => (
  <Svg>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Svg>
);

export const DuplicateIcon = () => (
  <Svg>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2M14 11v6M11 14h6" />
  </Svg>
);

export const CopyIcon = () => (
  <Svg>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Svg>
);

export const FrontIcon = () => (
  <Svg>
    <rect x="9" y="9" width="11" height="11" rx="2" fill="currentColor" />
    <path d="M15 5V4H4v11h1" />
  </Svg>
);

export const BackIcon = () => (
  <Svg>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M4 4h11v5H9v6H4z" fill="currentColor" />
  </Svg>
);

export const CheckIcon = () => (
  <Svg>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);

/** A target: scroll the chart to it. */
export const LocateIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="7" />
    <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
  </Svg>
);

export const ArrowLeftIcon = () => (
  <Svg>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);
