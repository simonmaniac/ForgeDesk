import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Columns2,
  Loader2,
  Play,
  Plus,
  Shield,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  EffortLevel,
  ModelDefinition,
  ProjectDto,
  ThreadDto,
  ThreadEventDto,
} from '@forgedesk/shared';
import { api } from '../api/client';
import { ActivityGroup, groupEventsForDisplay } from './ActivityGroup';
import { EffortSelector } from './EffortSelector';
import { formatTokens, formatUsd, THREAD_STATUS_META } from './format';
import { MarkdownContent } from './MarkdownContent';

interface ModelSlot {
  id: string;
  label: string;
  model: string;
  effort: EffortLevel;
}

interface CompareModelsModalProps {
  project: ProjectDto;
  models: ModelDefinition[];
  activeCompareThreadIds: string[];
  threads: ThreadDto[];
  eventsByThread: Record<string, ThreadEventDto[]>;
  streamingByThread: Record<string, { assistant: string; thinking: string }>;
  onStarted: (threadIds: string[]) => void;
  onResetCompare: () => void;
  onOpenThread: (threadId: string) => void;
  onClose: () => void;
}

function pickBestModelId(models: ModelDefinition[], keyword: string, fallback: string): string {
  const exact = models.find((m) => m.id === keyword);
  if (exact) return exact.id;
  const match = models.find((m) => m.id.toLowerCase().includes(keyword.toLowerCase()));
  return match?.id ?? models[0]?.id ?? fallback;
}

function shortModelName(modelId: string, models: ModelDefinition[]): string {
  const found = models.find((m) => m.id === modelId);
  if (found) {
    return found.label.replace(/\s*\(.*?\)\s*/g, '').replace(/^Claude\s+/i, '');
  }
  return modelId.replace(/^claude-/i, '');
}

export function CompareModelsModal({
  project,
  models,
  activeCompareThreadIds,
  threads,
  eventsByThread,
  streamingByThread,
  onStarted,
  onResetCompare,
  onOpenThread,
  onClose,
}: CompareModelsModalProps) {
  const defaultSonnet = useMemo(() => pickBestModelId(models, 'sonnet', 'sonnet'), [models]);
  const defaultOpus = useMemo(() => pickBestModelId(models, 'opus', 'opus'), [models]);
  const defaultHaiku = useMemo(() => pickBestModelId(models, 'haiku', 'haiku'), [models]);

  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [readOnly, setReadOnly] = useState(true);
  const [slots, setSlots] = useState<ModelSlot[]>([
    { id: 'A', label: 'Modell A', model: defaultSonnet, effort: 'medium' },
    { id: 'B', label: 'Modell B', model: defaultOpus, effort: 'medium' },
  ]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeThreads = useMemo(
    () =>
      activeCompareThreadIds
        .map((id) => threads.find((t) => t.id === id))
        .filter((t): t is ThreadDto => Boolean(t)),
    [activeCompareThreadIds, threads],
  );

  const showingResults = activeThreads.length > 0;

  const updateSlot = (idx: number, patch: Partial<ModelSlot>) => {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const handleAddThirdSlot = () => {
    if (slots.length >= 3) return;
    setSlots((prev) => [
      ...prev,
      { id: 'C', label: 'Modell C', model: defaultHaiku, effort: 'medium' },
    ]);
  };

  const handleRemoveSlot = (idx: number) => {
    if (slots.length <= 2) return;
    setSlots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleStart = async (e: FormEvent) => {
    e.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      setError('Bitte gib die Frage / Aufgabe ein, die du vergleichen möchtest.');
      return;
    }

    setStarting(true);
    setError(null);

    const shortTopic =
      title.trim() ||
      (cleanPrompt.length > 48 ? `${cleanPrompt.slice(0, 47).trimEnd()}…` : cleanPrompt);

    try {
      const created = await Promise.all(
        slots.map((slot) =>
          api.createThread(project.id, {
            title: `[A/B · ${shortModelName(slot.model, models)}] ${shortTopic}`,
            prompt: cleanPrompt,
            workspaceMode: 'direct_folder',
            permissionProfile: readOnly ? 'read_only' : project.permissionProfile,
            model: slot.model,
            effort: slot.effort,
          }),
        ),
      );
      onStarted(created.map((t) => t.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'A/B-Vergleich konnte nicht gestartet werden.');
    } finally {
      setStarting(false);
    }
  };

  const handleAbortThread = async (threadId: string) => {
    try {
      await api.abortThread(threadId);
    } catch {
      // Ignore
    }
  };

  const totalCompareCost = activeThreads.reduce((sum, t) => sum + t.totalCostUsd, 0);
  const anyRunning = activeThreads.some((t) => t.status === 'running' || t.status === 'queued');

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        className={`w-full rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col ${
          showingResults ? 'max-w-[95vw] xl:max-w-[1440px] h-[88vh]' : 'max-w-2xl max-h-[90vh]'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0 bg-[#161614]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Columns2 className="w-4 h-4 text-[#d97757] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-[#f2f0ea] truncate">
                A/B-Modell-Vergleich · {project.name}
              </h2>
              <p className="text-[11.5px] text-[#8a867e] truncate">
                {showingResults
                  ? `Direkter Qualitäts- & Preisvergleich · Gesamtkosten: ${formatUsd(totalCompareCost)}`
                  : 'Stelle exakt dieselbe Frage parallel an 2 oder 3 Modelle und vergleiche Antwort & Kosten nebeneinander.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showingResults && (
              <button
                type="button"
                onClick={onResetCompare}
                className="px-2.5 py-1.5 rounded-lg bg-[#262522] hover:bg-[#31302c] text-[12px] font-medium text-[#eceae4] transition-colors cursor-pointer"
              >
                Neuer Vergleich
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* BODY: SETUP OR LIVE SIDE-BY-SIDE */}
        {!showingResults ? (
          <form onSubmit={handleStart} className="p-5 space-y-4 overflow-y-auto">
            {error && (
              <div className="p-3 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12.5px] text-[#e88c84] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                Kurzer Titel (optional)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="z. B. Funktions-Empfehlungen oder Architektur-Review"
                className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2 text-[13px] text-[#eceae4] placeholder:text-[#66625b]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                Frage / Prompt (wird 1:1 an alle gewählten Modelle gesendet)
              </label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="z. B. Schau dir das Projekt an: Was fehlt aus deiner Sicht noch für einen produktionsreifen, perfekten Stand? Nenne die wichtigsten konkreten Empfehlungen."
                className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2.5 text-[13px] text-[#eceae4] placeholder:text-[#66625b] leading-relaxed"
              />
            </div>

            {/* Model Slots */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[#d8d5ce]">
                  Modelle im Vergleich ({slots.length})
                </span>
                {slots.length < 3 && (
                  <button
                    type="button"
                    onClick={handleAddThirdSlot}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#262522] hover:bg-[#31302c] text-[11.5px] text-[#eceae4] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3 text-[#d97757]" />
                    3. Modell hinzufügen (z. B. Haiku)
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {slots.map((slot, idx) => {
                  const hasOption = models.some((m) => m.id === slot.model);
                  return (
                    <div
                      key={slot.id}
                      className="p-3 rounded-lg bg-[#141413] border border-white/[0.08] flex items-center justify-between gap-2.5 flex-wrap"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="w-6 h-6 rounded-md bg-[#d97757]/16 border border-[#d97757]/30 text-[#f0a084] text-[11.5px] font-bold flex items-center justify-center shrink-0">
                          {slot.id}
                        </span>
                        <select
                          value={slot.model}
                          onChange={(e) => updateSlot(idx, { model: e.target.value })}
                          className="flex-1 min-w-[180px] bg-[#1b1a18] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-md px-2.5 py-1.5 text-[12.5px] text-[#eceae4]"
                        >
                          {!hasOption && <option value={slot.model}>{slot.model}</option>}
                          {models.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <EffortSelector
                          value={slot.effort}
                          onChange={(effort) => updateSlot(idx, { effort })}
                        />
                        {slots.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSlot(idx)}
                            title="Modell entfernen"
                            className="p-1.5 rounded-md text-[#7c7870] hover:text-[#e37d74] hover:bg-[#d9655b]/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Safety Toggle */}
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#141413] border border-white/[0.08] cursor-pointer">
              <input
                type="checkbox"
                checked={readOnly}
                onChange={(e) => setReadOnly(e.target.checked)}
                className="accent-[#d97757] mt-0.5"
              />
              <div className="text-[12px]">
                <div className="font-medium text-[#eceae4] inline-flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#8db3d9]" />
                  Nur Analyse (read_only) – empfohlen für A/B-Vergleiche
                </div>
                <p className="text-[11px] text-[#8a867e] mt-0.5">
                  Verhindert, dass parallele Modelle gleichzeitig Dateien im Ordner verändern. Jedes
                  Modell läuft als eigener Thread mit aktivem Kosten-Schutzlimit.
                </p>
              </div>
            </label>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg text-[12.5px] text-[#a8a49b] hover:text-[#eceae4] hover:bg-white/[0.05] cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={starting || !prompt.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-50 text-[#141413] text-[12.5px] font-semibold transition-colors cursor-pointer"
              >
                {starting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                {starting ? 'Starte Vergleich…' : `${slots.length} Modelle parallel starten`}
              </button>
            </div>
          </form>
        ) : (
          /* LIVE SIDE-BY-SIDE COMPARISON VIEW */
          <div className="flex-1 flex flex-col overflow-hidden">
            <div
              className={`flex-1 grid overflow-hidden divide-x divide-white/[0.08] ${
                activeThreads.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
              }`}
            >
              {activeThreads.map((thread, idx) => {
                const evs = eventsByThread[thread.id] ?? [];
                const stream = streamingByThread[thread.id];
                const blocks = groupEventsForDisplay(evs);
                const statusMeta = THREAD_STATUS_META[thread.status];
                const isRunning = thread.status === 'running' || thread.status === 'queued';
                const letter = String.fromCharCode(65 + idx);

                return (
                  <div key={thread.id} className="flex flex-col overflow-hidden bg-[#141413]">
                    {/* Column Header with Model + Price + Tokens */}
                    <div className="px-4 py-3 border-b border-white/[0.08] bg-[#191816] space-y-2 shrink-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-6 h-6 rounded-md bg-[#d97757]/16 border border-[#d97757]/30 text-[#f0a084] text-[11.5px] font-bold flex items-center justify-center shrink-0">
                            {letter}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[#f4f2ec] truncate">
                              {shortModelName(thread.model, models)}
                            </div>
                            <div className="text-[10.5px] text-[#8a867e] font-mono truncate">
                              {thread.model} · Effort: {thread.effort}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${statusMeta.badgeClass}`}
                          >
                            {isRunning ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : thread.status === 'failed' ? (
                              <AlertCircle className="w-3 h-3" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            {statusMeta.label}
                          </span>

                          {isRunning ? (
                            <button
                              type="button"
                              onClick={() => void handleAbortThread(thread.id)}
                              title="Diesen Lauf stoppen"
                              className="p-1 rounded-md bg-[#d9655b]/15 hover:bg-[#d9655b]/25 text-[#e88c84] cursor-pointer"
                            >
                              <Square className="w-3 h-3 fill-current" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                onOpenThread(thread.id);
                                onClose();
                              }}
                              title="Thread im Inspector öffnen"
                              className="p-1 rounded-md text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Prominent Cost & Token Strip */}
                      <div className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-white/[0.07] flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="text-[13px] font-semibold text-[#f4f2ec]">
                          {formatUsd(thread.totalCostUsd)}
                        </span>
                        <span className="text-[#8a867e] truncate">
                          In {formatTokens(thread.totalInputTokens)} · Out{' '}
                          {formatTokens(thread.totalOutputTokens)}
                          {thread.totalCacheWriteTokens > 0
                            ? ` · CW ${formatTokens(thread.totalCacheWriteTokens)}`
                            : ''}
                          {thread.totalCacheReadTokens > 0
                            ? ` · CR ${formatTokens(thread.totalCacheReadTokens)}`
                            : ''}
                        </span>
                      </div>
                    </div>

                    {/* Column Stream Body */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-3">
                      {blocks.map((block, bIdx) => {
                        if (block.kind === 'activity') {
                          return (
                            <ActivityGroup
                              key={block.id}
                              items={block.items}
                              isActiveGroup={isRunning && bIdx === blocks.length - 1}
                            />
                          );
                        }
                        const { event } = block;
                        if (event.type === 'user_message') return null;

                        if (event.type === 'assistant_message') {
                          return (
                            <div
                              key={event.id}
                              className="rounded-xl bg-[#1b1a18] border border-white/[0.06] px-3.5 py-3"
                            >
                              <MarkdownContent content={event.content} compact />
                            </div>
                          );
                        }

                        if (event.type === 'error') {
                          return (
                            <div
                              key={event.id}
                              className="rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 px-3 py-2 text-[12px] text-[#eda099] whitespace-pre-wrap"
                            >
                              <div className="font-semibold mb-0.5">{event.title || 'Fehler'}</div>
                              {event.content}
                            </div>
                          );
                        }

                        if (event.type === 'result') {
                          return (
                            <div
                              key={event.id}
                              className="flex items-center gap-1.5 text-[10.5px] font-mono text-[#7c7870]"
                            >
                              <CheckCircle2 className="w-3 h-3 text-[#5ea87d] shrink-0" />
                              <span>{event.content}</span>
                            </div>
                          );
                        }
                        return null;
                      })}

                      {stream?.thinking && (
                        <div className="rounded-lg bg-[#191816] border border-white/[0.06] px-3 py-2 text-[11.5px] text-[#8f8b83]">
                          <div className="flex items-center gap-1.5 mb-1 text-[10.5px] text-[#a8a49b]">
                            <Brain className="w-3 h-3 animate-pulse" />
                            Denkt nach…
                          </div>
                          <div className="whitespace-pre-wrap max-h-28 overflow-y-auto">
                            {stream.thinking}
                          </div>
                        </div>
                      )}

                      {stream?.assistant && (
                        <div className="rounded-xl bg-[#1b1a18] border border-[#d97757]/25 px-3.5 py-3">
                          <MarkdownContent content={stream.assistant} compact />
                        </div>
                      )}

                      {isRunning && !stream?.assistant && (
                        <div className="flex items-center gap-2 text-[12px] text-[#a8a49b]">
                          <Loader2 className="w-3.5 h-3.5 text-[#d97757] animate-spin" />
                          <span>{thread.statusSummary || 'Analysiert im Verzeichnis…'}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="px-5 py-2.5 border-t border-white/[0.08] bg-[#161614] flex items-center justify-between text-[11.5px] text-[#8a867e] shrink-0">
              <span>
                {anyRunning
                  ? 'Vergleich läuft live – du kannst das Fenster auch schließen, alle Threads laufen im Hintergrund weiter.'
                  : 'Alle Vergleichs-Threads sind abgeschlossen und bleiben dauerhaft im Threads-Tab gespeichert.'}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1 rounded-lg bg-[#262522] hover:bg-[#31302c] text-[#eceae4] font-medium cursor-pointer"
              >
                Schließen
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
