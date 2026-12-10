import type { EffortLevel } from '@forgedesk/shared';

interface EffortSelectorProps {
  value: EffortLevel;
  onChange: (level: EffortLevel) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
}

const OPTIONS: Array<{ value: EffortLevel; label: string; title: string }> = [
  { value: 'low', label: 'Niedrig', title: 'Schneller & sparsamer (Effort: low)' },
  { value: 'medium', label: 'Mittel', title: 'Ausgewogen für den Alltag (Effort: medium)' },
  { value: 'high', label: 'Hoch', title: 'Tieferes Nachdenken für komplexe Aufgaben (Effort: high)' },
];

export function EffortSelector({
  value,
  onChange,
  disabled = false,
  size = 'sm',
}: EffortSelectorProps) {
  const padClass = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1.5 text-[12px]';

  return (
    <div
      role="group"
      aria-label="Modell-Effort"
      className={`inline-flex items-center rounded-md bg-[#141413] border border-white/[0.09] p-0.5 ${
        disabled ? 'opacity-50 pointer-events-none' : ''
      }`}
    >
      {OPTIONS.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`${padClass} rounded-[4px] font-medium transition-colors cursor-pointer ${
              active
                ? 'bg-[#d97757]/22 text-[#f1a186]'
                : 'text-[#8c8880] hover:text-[#eceae4]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
