import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Send, Sparkles, X } from 'lucide-react';
import type { DecisionCardDto } from '@forgedesk/shared';
import { api } from '../api/client';

interface DecisionCardProps {
  card: DecisionCardDto;
  onResolved: (updated: DecisionCardDto) => void;
  onOpenThread?: (threadId: string) => void;
}

export function DecisionCard({ card, onResolved, onOpenThread }: DecisionCardProps) {
  const [freeText, setFreeText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleChooseOption = async (key: string) => {
    setSubmitting(true);
    try {
      const updated = await api.resolveDecision(card.id, { selectedKey: key });
      onResolved(updated);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFreeTextSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!freeText.trim()) return;
    setSubmitting(true);
    try {
      const updated = await api.resolveDecision(card.id, { freeText: freeText.trim() });
      setFreeText('');
      onResolved(updated);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = async () => {
    setSubmitting(true);
    try {
      const updated = await api.dismissDecision(card.id);
      onResolved(updated);
    } finally {
      setSubmitting(false);
    }
  };

  if (card.status !== 'pending') {
    const chosenOption = card.options.find((o) => o.key === card.selectedKey);
    return (
      <div className="rounded-xl bg-[#1a1917] border border-white/[0.07] px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-[#5ea87d] shrink-0" />
          <span className="font-medium text-[#cfcbb8] truncate">{card.title}</span>
          <span className="text-[#7c7870]">→</span>
          <span className="text-[#7cc89c] truncate">
            {card.freeTextAnswer ||
              (chosenOption ? `${chosenOption.key}: ${chosenOption.label}` : card.status)}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-[#1f1c18] border border-[#d8a24a]/35 p-4 space-y-3 shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#e0a853] shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#e0a853]">
              Needs you
            </span>
            {card.threadId && onOpenThread && (
              <button
                type="button"
                onClick={() => onOpenThread(card.threadId!)}
                className="text-[11px] text-[#d97757] hover:underline cursor-pointer"
              >
                Thread öffnen
              </button>
            )}
          </div>
          <h4 className="mt-1 text-[14px] font-semibold text-[#f4f2ec]">{card.title}</h4>
          <p className="mt-1 text-[12.5px] text-[#cfcbb8] leading-relaxed whitespace-pre-wrap">
            {card.summary}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleDismiss()}
          disabled={submitting}
          title="Verwerfen"
          className="p-1 rounded-md text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Options */}
      <div className="space-y-1.5">
        {card.options.map((opt) => (
          <button
            key={opt.key}
            type="button"
            disabled={submitting}
            onClick={() => void handleChooseOption(opt.key)}
            className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-50 ${
              opt.recommended
                ? 'bg-[#d97757]/12 hover:bg-[#d97757]/20 border-[#d97757]/40'
                : 'bg-[#171614] hover:bg-[#23221f] border-white/[0.08]'
            }`}
          >
            <span className="mt-0.5 w-5 h-5 rounded bg-white/[0.08] text-[11.5px] font-mono font-semibold text-[#f2f0ea] flex items-center justify-center shrink-0">
              {opt.key}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[12.5px] font-medium text-[#f2f0ea]">{opt.label}</span>
                {opt.recommended && (
                  <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-[#d97757]/22 text-[#f1a186] font-medium">
                    <Sparkles className="w-2.5 h-2.5" />
                    Empfohlen
                  </span>
                )}
              </div>
              {opt.description && (
                <p className="text-[11.5px] text-[#9b978e] mt-0.5 leading-snug">
                  {opt.description}
                </p>
              )}
            </div>
          </button>
        ))}
      </div>

      {card.allowFreeText && (
        <form onSubmit={handleFreeTextSubmit} className="flex gap-2 pt-1">
          <input
            type="text"
            value={freeText}
            onChange={(e) => setFreeText(e.target.value)}
            placeholder="Oder eigene Antwort eingeben…"
            disabled={submitting}
            className="flex-1 bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-1.5 text-[12px] text-[#eceae4] placeholder:text-[#6d6962]"
          />
          <button
            type="submit"
            disabled={submitting || !freeText.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-40 text-[#141413] text-[12px] font-semibold cursor-pointer"
          >
            <Send className="w-3 h-3" />
            Antworten
          </button>
        </form>
      )}
    </div>
  );
}
