/** The alert sound picker: a tab per category, a card per sound and the default chime. Choosing one plays it. */
import { useState } from 'react';
import {
  DEFAULT_SOUND_ID,
  SOUND_CATEGORIES,
  findSound,
  pickerPlace,
  playAlertSound,
  soundPages,
  type AlertSound,
} from '../../lib/alertSounds.ts';

interface Props {
  value: string;
  onChange(id: string): void;
}

function Waveform({ peaks }: { peaks: readonly number[] }) {
  return (
    <svg className="sound-wave" viewBox={`0 0 ${peaks.length * 4} 32`} preserveAspectRatio="none" aria-hidden="true">
      {peaks.map((p, i) => {
        const height = Math.max(1.5, p * 26);
        return <rect key={i} x={i * 4 + 1} y={(32 - height) / 2} width={2} height={height} rx={1} />;
      })}
    </svg>
  );
}

function Check() {
  return (
    <svg className="sound-check" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6.5 4.8 9 10 3" />
    </svg>
  );
}

export function SoundPicker({ value, onChange }: Props) {
  const [place, setPlace] = useState(() => pickerPlace(value));
  const pages = soundPages(place.category);
  const chosen = findSound(value).id;

  const choose = (id: string) => {
    onChange(id);
    playAlertSound(id);
  };

  const card = (s: AlertSound) => {
    const on = s.id === chosen;
    return (
      <button key={s.id} type="button" className="sound-card" aria-pressed={on} onClick={() => choose(s.id)}>
        <span className="sound-card-face">
          <Waveform peaks={s.peaks} />
          {on && <Check />}
        </span>
        <span className="sound-card-label">
          <span className="sound-card-name">{s.name}</span>
          <span className="sound-card-time">{s.duration.toFixed(1)} s</span>
        </span>
      </button>
    );
  };

  return (
    <div className="sound-picker" role="group" aria-label="Alert sound">
      <div className="sound-tabs">
        {SOUND_CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            className="sound-tab"
            aria-pressed={c === place.category}
            onClick={() => setPlace({ category: c, page: 0 })}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="sound-grid">{pages[place.page]?.map(card)}</div>
      {pages.length > 1 && (
        <div className="sound-dots">
          {pages.map((_, i) => (
            <button
              key={i}
              type="button"
              className="sound-dot"
              aria-label={`Page ${i + 1}`}
              aria-pressed={i === place.page}
              onClick={() => setPlace({ category: place.category, page: i })}
            />
          ))}
        </div>
      )}
      <button
        type="button"
        className="sound-default"
        aria-pressed={chosen === DEFAULT_SOUND_ID}
        onClick={() => choose(DEFAULT_SOUND_ID)}
      >
        <span className="sound-default-mark">{chosen === DEFAULT_SOUND_ID && <Check />}</span>
        Default
      </button>
    </div>
  );
}
