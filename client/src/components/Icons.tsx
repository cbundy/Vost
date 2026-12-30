import type { ReactNode } from 'react';

/** Small inline SVG icons shared by the top bar (no icon library). All inherit the text colour. */
function Svg({ size = 14, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      className="topbar-icon"
      width={size}
      height={size}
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

export const ListIcon = () => (
  <Svg size={16}>
    <line x1="8" y1="6" x2="21" y2="6" />
    <line x1="8" y1="12" x2="21" y2="12" />
    <line x1="8" y1="18" x2="21" y2="18" />
    <line x1="3" y1="6" x2="3.01" y2="6" />
    <line x1="3" y1="12" x2="3.01" y2="12" />
    <line x1="3" y1="18" x2="3.01" y2="18" />
  </Svg>
);

export const DatabaseIcon = () => (
  <Svg size={16}>
    <ellipse cx="12" cy="5" rx="9" ry="3" />
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
  </Svg>
);

export const IndicatorIcon = () => (
  <Svg size={16}>
    <polyline points="3 17 9 11 13 15 21 7" />
  </Svg>
);

export const OptionsIcon = () => (
  <Svg size={16}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 12h18" />
    <path d="M12 3v18" />
  </Svg>
);

export const OrderbookIcon = () => (
  <Svg size={16}>
    <path d="M4 4v16" />
    <path d="M4 6h8" />
    <path d="M4 10h13" />
    <path d="M4 14h16" />
    <path d="M4 18h10" />
  </Svg>
);

export const ChatIcon = () => (
  <Svg size={16}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    <path d="M8 8h8" />
    <path d="M8 12h5" />
  </Svg>
);

export const InboxIcon = () => (
  <Svg size={15}>
    <path d="M22 12h-6l-2 3h-4l-2-3H2" />
    <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
  </Svg>
);

export const UploadIcon = () => (
  <Svg>
    <path d="M12 16V4" />
    <path d="m6 10 6-6 6 6" />
    <path d="M4 20h16" />
  </Svg>
);

export const InfoIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" />
    <path d="M12 7.5v.01" />
  </Svg>
);

export const RefreshIcon = () => (
  <Svg>
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </Svg>
);

export const RangeIcon = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </Svg>
);

export const StarIcon = () => (
  <Svg>
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
  </Svg>
);

export const SearchIcon = () => (
  <Svg size={16}>
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.6" y2="16.6" />
  </Svg>
);

export const MoreIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
);

export const ReplayIcon = () => (
  <Svg>
    <path d="M3 12a9 9 0 1 0 2.64-6.36" />
    <path d="M3 4v5h5" />
    <path d="m10 9 5 3-5 3z" />
  </Svg>
);

export const UndoIcon = () => (
  <Svg>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
);

export const RedoIcon = () => (
  <Svg>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </Svg>
);

const Glyph = ({ children }: { children: ReactNode }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {children}
  </svg>
);
export const StepBackIcon = () => (
  <Glyph>
    <path d="M6 5h2.5v14H6zM20 5v14L9.5 12z" />
  </Glyph>
);
export const StepForwardIcon = () => (
  <Glyph>
    <path d="M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z" />
  </Glyph>
);
export const PlayIcon = () => (
  <Glyph>
    <path d="M7 4v16l13-8z" />
  </Glyph>
);
export const PauseIcon = () => (
  <Glyph>
    <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
  </Glyph>
);

export const BellIcon = () => (
  <Svg size={15}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </Svg>
);

/** Stacked layers: the object tree. */
export const LayersIcon = () => (
  <Svg size={16}>
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 12 12 17 22 12" />
    <polyline points="2 17 12 22 22 17" />
  </Svg>
);

export const PanelRightIcon = () => (
  <Svg size={16}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M15 3v18" />
  </Svg>
);

export const HelpIcon = () => (
  <Svg size={16}>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </Svg>
);

export const GearIcon = () => (
  <Svg size={16}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Svg>
);

/** A half-filled circle: the colour mode. */
export const ContrastIcon = () => (
  <Svg size={16}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7a5 5 0 0 1 0 10z" />
  </Svg>
);

export const PaletteIcon = () => (
  <Svg size={16}>
    <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-1.3-1-1.4-1-2.5 0-.9.7-1.6 1.7-1.6H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z" />
    <path d="M7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01" />
  </Svg>
);

/** A die: something picked at random. */
export const ShuffleIcon = () => (
  <Svg size={16}>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01" />
  </Svg>
);

export const UpDownIcon = () => (
  <Svg>
    <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
  </Svg>
);

export const CheckIcon = () => (
  <Svg>
    <path d="M20 6 9 17l-5-5" />
  </Svg>
);

/** A generic person: the profile-style menu button of the OpenMarket top bar. */
export const PersonIcon = () => (
  <Svg size={16}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
  </Svg>
);

/** An alarm clock: the Alerts button of the OpenMarket toolbar (the bell there is the Inbox). */
export const AlarmIcon = () => (
  <Svg size={16}>
    <circle cx="12" cy="13" r="7" />
    <polyline points="12 10 12 13 14 15" />
    <path d="M5 4 2 7M19 4l3 3" />
  </Svg>
);

/** The Settings pages' icons. */
export const ModeIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7a5 5 0 0 1 0 10z" />
  </Svg>
);

export const ChartsIcon = () => (
  <Svg>
    <path d="M7 3v3M7 16v5M17 3v5M17 18v3" />
    <rect x="4" y="6" width="6" height="10" rx="1" />
    <rect x="14" y="8" width="6" height="10" rx="1" />
  </Svg>
);

export const KeyboardIcon = () => (
  <Svg>
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 15h10" />
  </Svg>
);

export const PerformanceIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 12l4-3" />
  </Svg>
);

export const NotesIcon = () => (
  <Svg>
    <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
    <path d="M14 3v5h5M9 13h6M9 17h6" />
  </Svg>
);

export const CloseIcon = () => (
  <Svg>
    <path d="M6 6l12 12" />
    <path d="M18 6 6 18" />
  </Svg>
);

/** An anticlockwise arrow: recentre and reset to defaults. */
export const ResetIcon = () => (
  <Svg>
    <path d="M3 12a9 9 0 1 0 2.64-6.36" />
    <path d="M3 3v6h6" />
  </Svg>
);

export const CameraIcon = () => (
  <Svg>
    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" />
    <circle cx="12" cy="13" r="3" />
  </Svg>
);

export const DownloadIcon = () => (
  <Svg>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
  </Svg>
);

export const ChevronDownIcon = () => (
  <Svg size={12}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);

export const PlusIcon = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const CompassIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5z" />
  </Svg>
);

export const PencilIcon = () => (
  <Svg>
    <path d="M17 3a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5z" />
  </Svg>
);

export const TrashIcon = () => (
  <Svg>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Svg>
);

export const LayoutsIcon = () => (
  <Svg size={16}>
    <rect x="3" y="3" width="18" height="13" rx="4" />
    <line x1="7" y1="21" x2="17" y2="21" />
  </Svg>
);
