import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Edit3,
  Folder,
  FolderGit2,
  GitBranch,
  Loader2,
  Pin,
  Plus,
  RotateCcw,
  Send,
  Server,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  CoordinatorEventDto,
  CoordinatorSessionDto,
  DecisionCardDto,
  EffortLevel,
  ModelDefinition,
  ProjectDto,
  SettingsStatusDto,
} from '@forgedesk/shared';
import { api } from '../api/client';
import { DecisionCard } from './DecisionCard';
import { EffortSelector } from './EffortSelector';
import { formatUsd, PERMISSION_PROFILE_META } from './format';

interface CenterPanelProps {
  project: ProjectDto | null;
  coordinator: CoordinatorSessionDto | null;
  coordinatorEvents: CoordinatorEventDto[];
  streamingText: string;
  streamingThinking: string;
  decisions: DecisionCardDto[];
  models: ModelDefinition[];
  settings: SettingsStatusDto | null;
  onSelectThread: (threadId: string) => void;
  onDecisionUpdated: (card: DecisionCardDto) => void;
  onCoordinatorUpdated: (session: CoordinatorSessionDto) => void;
  onCoordinatorReset: () => void;
  onEditProject: () => void;
  onTogglePin: () => void;
  onDeleteProject: () => void;
  onOpenContextTab: () => void;
  onOpenSettings: () => void;
  onCreateProject: () => void;
}

function FormattedCoordinatorText({ text }: { text: string }) {
  const parts = useMemo(() => {
    const segments: Array<{ kind: 'text' | 'code'; content: string; lang?: string }> = [];
    const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ kind: 'text', content: text.slice(lastIndex, match.index) });
      }
      segments.push({ kind: 'code', lang: match[1] || undefined, content: match[2] ?? '' });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      segments.push({ kind: 'text', content: text.slice(lastIndex) });
    }
    return segments;
  }, [text]);

  return (
    <div className="space-y-2.5 text-[13.5px] leading-relaxed text-[#eceae4]">
      {parts.map((part, idx) =>
        part.kind === 'code' ? (
          <div key={idx} className="rounded-lg bg-[#111110] border border-white/[0.08] overflow-hidden">
            {part.lang && (
              <div className="px-3 py-1 bg-white/[0.03] border-b border-white/[0.06] text-[10.5px] font-mono text-[#8a867e]">
                {part.lang}
              </div>
            )}
            <pre className="p-3 overflow-x-auto text-[12px] font-mono text-[#dcd9d0] leading-relaxed">
              <code>{part.content}</code>
            </pre>
          </div>
        ) : (
          <div key={idx} className="whitespace-pre-wrap break-words">
            {part.content}
          </div>
        ),
      )}
    </div>
  );
}

function CoordinatorToolPill({
  event,
  resultEvent,
  running,
}: {
  event: CoordinatorEventDto;
  resultEvent?: CoordinatorEventDto;
  running: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rawName = event.title || 'Tool';
  const displayName = rawName.replace(/^mcp__forgedesk__/, '');
  const isPending = !resultEvent && running;
  const isError = Boolean(resultEvent?.metadata?.isError);

  return (
    <div className="rounded-lg bg-[#191816] border border-white/[0.07] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/[0.03] cursor-pointer"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#7c7870] shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[#7c7870] shrink-0" />
        )}
        <Wrench className="w-3 h-3 text-[#d97757] shrink-0" />
        <span className="text-[11.5px] font-mono text-[#cfcbb8] flex-1 truncate">{displayName}</span>
        {isPending ? (
          <Loader2 className="w-3 h-3 text-[#d97757] animate-spin shrink-0" />
        ) : resultEvent ? (
          isError ? (
            <AlertCircle className="w-3 h-3 text-[#d9655b] shrink-0" />
          ) : (
            <CheckCircle2 className="w-3 h-3 text-[#5ea87d] shrink-0" />
          )
        ) : null}
      </button>
      {open && (
        <div className="border-t border-white/[0.06] bg-[#131312] p-2.5 space-y-2 text-[11.5px] font-mono text-[#c5c1b8]">
          <pre className="overflow-x-auto max-h-40 whitespace-pre-wrap break-all">{event.content}</pre>
          {resultEvent && (
            <pre className="pt-2 border-t border-white/[0.06] overflow-x-auto max-h-48 whitespace-pre-wrap break-words text-[#a8a49b]">
              {resultEvent.content}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function CollapsibleThinking({ content }: { content: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg bg-[#191816] border border-white/[0.06] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[11.5px] text-[#8f8b83] hover:text-[#eceae4] cursor-pointer"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Brain className="w-3.5 h-3.5" />
        <span>Gedankengang ({content.length} Zeichen)</span>
      </button>
      {open && (
        <div className="px-3 pb-2.5 pt-1 text-[12px] text-[#9b978e] whitespace-pre-wrap border-t border-white/[0.05] max-h-56 overflow-y-auto">
          {content}
        </div>
      )}
    </div>
  );
}

export function CenterPanel({
  project,
  coordinator,
  coordinatorEvents,
  streamingText,
  streamingThinking,
  decisions,
  models,
  settings,
  onSelectThread,
  onDecisionUpdated,
  onCoordinatorUpdated,
  onCoordinatorReset,
  onEditProject,
  onTogglePin,
  onDeleteProject,
  onOpenContextTab,
  onOpenSettings,
  onCreateProject,
}: CenterPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [selectedEffort, setSelectedEffort] = useState<EffortLevel>('medium');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!project) return;
    setSelectedModel(coordinator?.model || project.defaultModel);
    setSelectedEffort(coordinator?.effort || project.defaultEffort || 'medium');
    setError(null);
  }, [project?.id, project?.defaultModel, project?.defaultEffort, coordinator?.model, coordinator?.effort]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [coordinatorEvents.length, streamingText, streamingThinking]);

  const pairedEvents = useMemo(() => {
    const resultByToolId = new Map<string, CoordinatorEventDto>();
    const consumedResultIds = new Set<string>();

    for (const ev of coordinatorEvents) {
      if (ev.type === 'tool_result' && typeof ev.metadata?.toolUseId === 'string') {
        resultByToolId.set(ev.metadata.toolUseId, ev);
      }
    }

    const items: Array<{ event: CoordinatorEventDto; toolResult?: CoordinatorEventDto }> = [];
    for (const ev of coordinatorEvents) {
      if (ev.type === 'tool_use' && typeof ev.metadata?.toolUseId === 'string') {
        const res = resultByToolId.get(ev.metadata.toolUseId);
        if (res) consumedResultIds.add(res.id);
        items.push({ event: ev, toolResult: res });
      } else if (ev.type === 'tool_result' && consumedResultIds.has(ev.id)) {
        continue;
      } else {
        items.push({ event: ev });
      }
    }
    return items;
  }, [coordinatorEvents]);

  if (!project) {
    return (
      <main className="flex-1 min-w-[360px] h-full bg-[#141413] flex items-center justify-center p-8">
        <div className="max-w-md text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#d97757]/14 border border-[#d97757]/30 flex items-center justify-center text-[#d97757]">
            <Sparkles className="w-6 h-6" />
          </div>
          <h2 className="text-[19px] font-semibold tracking-tight text-[#f2f0ea]">
            Willkommen in ForgeDesk
          </h2>
          <p className="text-[13.5px] text-[#9c988f] leading-relaxed">
            Dein lokaler Multi-Agent-Workspace mit Projekt-Koordinator, automatischer
            Thread-Orchestrierung und direktem Zugriff auf deine lokalen Repos.
          </p>
          <div className="pt-1 flex items-center justify-center flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onCreateProject}
              className="inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2.5 rounded-lg bg-[#d97757] hover:bg-[#e48667] text-[#141413] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.4] shrink-0" />
              Erstes Projekt anlegen
            </button>
            {!settings?.anthropicKeyConfigured && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="whitespace-nowrap px-4 py-2.5 rounded-lg bg-[#22211f] hover:bg-[#2c2b27] border border-white/[0.09] text-[13px] text-[#eceae4] transition-colors cursor-pointer"
              >
                API-Key einrichten
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const isRunning = coordinator?.status === 'running';
  const permMeta = PERMISSION_PROFILE_META[project.permissionProfile];
  const pendingDecisions = decisions.filter((d) => d.status === 'pending');
  const hasModelOption = models.some((m) => m.id === selectedModel);

  const handleSend = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim() || isRunning) return;

    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.sendCoordinatorMessage(project.id, {
        prompt: prompt.trim(),
        model: selectedModel || project.defaultModel,
        effort: selectedEffort,
      });
      setPrompt('');
      onCoordinatorUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nachricht konnte nicht gesendet werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleAbort = async () => {
    try {
      await api.abortCoordinator(project.id);
    } catch {
      // Ignore
    }
  };

  const handleReset = async () => {
    if (coordinatorEvents.length === 0) return;
    const confirmed = window.confirm(
      'Koordinator-Chat zurücksetzen? Deine bestehenden Worker-Threads bleiben erhalten.',
    );
    if (!confirmed) return;
    const updated = await api.resetCoordinator(project.id);
    onCoordinatorUpdated(updated);
    onCoordinatorReset();
  };

  return (
    <main className="flex-1 min-w-[380px] h-full bg-[#141413] border-r border-white/[0.08] flex flex-col overflow-hidden">
      {/* Project Header */}
      <header className="px-5 py-3.5 border-b border-white/[0.08] bg-[#161614] shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[16.5px] font-semibold tracking-tight text-[#f4f2ec] truncate">
                {project.name}
              </h2>
              <span
                title={permMeta.description}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-mono ${permMeta.tone}`}
              >
                <Shield className="w-3 h-3" />
                {permMeta.shortLabel}
              </span>
              {coordinator && coordinator.totalCostUsd > 0 && (
                <span className="text-[11px] font-mono text-[#7c7870]">
                  Koordinator: {formatUsd(coordinator.totalCostUsd)}
                </span>
              )}
            </div>
            {project.description && (
              <p className="text-[12px] text-[#8f8b83] mt-0.5">{project.description}</p>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void handleReset()}
              title="Koordinator-Chat neu starten"
              className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onTogglePin}
              title={project.pinned ? 'Nicht mehr anpinnen' : 'Projekt anpinnen'}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                project.pinned
                  ? 'text-[#d97757] bg-[#d97757]/12'
                  : 'text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06]'
              }`}
            >
              <Pin className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onEditProject}
              title="Projekt bearbeiten"
              className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onDeleteProject}
              title="Projekt löschen"
              className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#e37d74] hover:bg-[#d9655b]/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Linked Targets Chips */}
        <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
          {project.targets.map((target) => (
            <button
              key={target.id}
              type="button"
              onClick={onOpenContextTab}
              title={target.path}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] border transition-colors cursor-pointer ${
                target.exists === false
                  ? 'bg-[#d9655b]/10 border-[#d9655b]/30 text-[#e88c84]'
                  : 'bg-[#1f1e1c] hover:bg-[#272623] border-white/[0.08] text-[#cfcbb8]'
              }`}
            >
              {target.kind === 'git_repo' ? (
                <FolderGit2 className="w-3 h-3 text-[#d97757]" />
              ) : target.kind === 'infra_context' ? (
                <Server className="w-3 h-3 text-[#8db3d9]" />
              ) : (
                <Folder className="w-3 h-3 text-[#a8a49b]" />
              )}
              <span className="max-w-[160px] truncate">{target.label}</span>
              {target.repoSlug && (
                <span className="text-[10px] font-mono text-[#7c7870]">{target.repoSlug}</span>
              )}
            </button>
          ))}
          <button
            type="button"
            onClick={onOpenContextTab}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border border-dashed border-white/[0.14] text-[#9b978e] hover:text-[#eceae4] hover:border-white/[0.28] transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Ziel / MEMORY
          </button>
        </div>
      </header>

      {/* Missing API Key Banner */}
      {settings && !settings.anthropicKeyConfigured && (
        <div className="mx-5 mt-3 p-3 rounded-lg bg-[#d8a24a]/10 border border-[#d8a24a]/25 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 text-[12px] text-[#e6ba6c]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Kein <code className="font-mono">ANTHROPIC_API_KEY</code> aktiv.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-2.5 py-1 rounded-md bg-[#d8a24a]/20 hover:bg-[#d8a24a]/30 text-[#f4d498] text-[11.5px] font-medium shrink-0 cursor-pointer"
          >
            Key hinterlegen
          </button>
        </div>
      )}

      {/* Pinned "Needs you" Decision Cards Block */}
      {pendingDecisions.length > 0 && (
        <div className="px-5 pt-3 pb-2 border-b border-white/[0.08] bg-[#181614] space-y-2.5 max-h-[38%] overflow-y-auto shrink-0">
          {pendingDecisions.map((card) => (
            <DecisionCard
              key={card.id}
              card={card}
              onResolved={onDecisionUpdated}
              onOpenThread={onSelectThread}
            />
          ))}
        </div>
      )}

      {/* Coordinator Chat Stream */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5">
        {pairedEvents.length === 0 && !streamingText && !streamingThinking ? (
          <div className="h-full flex items-center justify-center">
            <div className="max-w-md text-center space-y-3">
              <div className="w-10 h-10 mx-auto rounded-xl bg-[#d97757]/12 border border-[#d97757]/25 flex items-center justify-center text-[#d97757]">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-[#f2f0ea]">
                  Koordinator für {project.name}
                </h3>
                <p className="text-[12.5px] text-[#8f8b83] mt-1 leading-relaxed">
                  Chatt einfach los. Einfache Fragen beantwortet der Koordinator direkt – bei
                  Code-Änderungen oder größeren Aufgaben startet oder steuert er automatisch die
                  passenden Worker-Threads rechts.
                </p>
              </div>
              <div className="pt-1 flex flex-wrap justify-center gap-1.5">
                {[
                  'Was liegt aktuell in diesem Projekt?',
                  'Gibt es offene Baustellen oder TODOs?',
                  'Prüfe Build & Tests und behebe eventuelle Fehler',
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setPrompt(suggestion)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#1c1b19] hover:bg-[#252420] border border-white/[0.07] text-[11.5px] text-[#cfcbb8] transition-colors cursor-pointer"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {pairedEvents.map(({ event, toolResult }) => {
              if (event.type === 'user_message') {
                return (
                  <div key={event.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#262420] border border-white/[0.08] px-4 py-2.5">
                      <div className="text-[13.5px] text-[#f5f3ee] whitespace-pre-wrap break-words">
                        {event.content}
                      </div>
                    </div>
                  </div>
                );
              }

              if (event.type === 'thinking') {
                return <CollapsibleThinking key={event.id} content={event.content} />;
              }

              if (event.type === 'tool_use') {
                return (
                  <CoordinatorToolPill
                    key={event.id}
                    event={event}
                    resultEvent={toolResult}
                    running={isRunning}
                  />
                );
              }

              if (event.type === 'assistant_message') {
                return (
                  <div
                    key={event.id}
                    className="rounded-xl bg-[#1a1917] border border-white/[0.06] px-4 py-3"
                  >
                    <FormattedCoordinatorText text={event.content} />
                  </div>
                );
              }

              if (event.type === 'status' && typeof event.metadata?.threadId === 'string') {
                const threadId = event.metadata.threadId;
                const branch =
                  typeof event.metadata.branchName === 'string' ? event.metadata.branchName : null;
                return (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => onSelectThread(threadId)}
                    className="w-full text-left rounded-xl bg-[#1d1b18] hover:bg-[#25221e] border border-[#d97757]/30 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#e68a6b]">
                        {event.title || 'Worker-Thread'}
                      </div>
                      <div className="text-[12.5px] text-[#f2f0ea] truncate mt-0.5">
                        {event.content}
                      </div>
                      {branch && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono text-[#7cc89c]">
                          <GitBranch className="w-3 h-3" />
                          {branch}
                        </div>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#d97757] shrink-0">
                      Öffnen
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                );
              }

              if (event.type === 'error') {
                return (
                  <div
                    key={event.id}
                    className="rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 px-3.5 py-2.5 text-[12.5px] text-[#eda099] whitespace-pre-wrap"
                  >
                    <div className="font-semibold mb-0.5 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {event.title || 'Fehler'}
                    </div>
                    {event.content}
                  </div>
                );
              }

              if (event.type === 'result') {
                return (
                  <div
                    key={event.id}
                    className="flex items-center gap-2 text-[11px] font-mono text-[#726e66]"
                  >
                    <CheckCircle2 className="w-3 h-3 text-[#5ea87d] shrink-0" />
                    <span>{event.content}</span>
                  </div>
                );
              }

              return (
                <div key={event.id} className="text-[11.5px] text-[#837f77] px-1">
                  {event.title ? <strong className="text-[#a8a49b]">{event.title}: </strong> : null}
                  {event.content}
                </div>
              );
            })}

            {streamingThinking && (
              <div className="rounded-lg bg-[#191816] border border-white/[0.06] px-3 py-2 text-[12px] text-[#8f8b83]">
                <div className="flex items-center gap-1.5 mb-1 text-[11px] text-[#a8a49b]">
                  <Brain className="w-3.5 h-3.5 animate-pulse" />
                  Koordinator denkt nach…
                </div>
                <div className="whitespace-pre-wrap max-h-36 overflow-y-auto">
                  {streamingThinking}
                </div>
              </div>
            )}

            {streamingText && (
              <div className="rounded-xl bg-[#1a1917] border border-[#d97757]/25 px-4 py-3">
                <FormattedCoordinatorText text={streamingText} />
              </div>
            )}

            {isRunning && !streamingText && (
              <div className="flex items-center gap-2 text-[12px] text-[#a8a49b] py-1">
                <Loader2 className="w-3.5 h-3.5 text-[#d97757] animate-spin" />
                <span>Koordinator prüft Threads & Projektkontext…</span>
              </div>
            )}

            <div ref={chatEndRef} />
          </>
        )}
      </div>

      {/* Bottom Sticky Coordinator Chat Input */}
      <form
        onSubmit={handleSend}
        className="p-4 border-t border-white/[0.08] bg-[#171715] space-y-2 shrink-0"
      >
        {error && (
          <div className="p-2.5 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12px] text-[#e88c84]">
            {error}
          </div>
        )}

        <div className="rounded-xl bg-[#1f1e1c] border border-white/[0.1] focus-within:border-[#d97757]/55 transition-colors">
          <textarea
            id="input-coordinator-prompt"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isRunning}
            placeholder={
              isRunning
                ? 'Koordinator antwortet…'
                : 'Frage stellen oder Aufgabe beschreiben… (Enter zum Senden, Shift+Enter für Zeilenumbruch)'
            }
            className="w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-[13px] text-[#f2f0ea] placeholder:text-[#6f6b64] focus:outline-none disabled:opacity-50"
          />

          <div className="px-3 pb-2.5 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={isRunning}
                className="bg-[#141413] border border-white/[0.09] rounded-md px-2 py-1 text-[11.5px] text-[#cfcbb8] focus:outline-none focus:border-[#d97757]/50 max-w-[190px]"
              >
                {!hasModelOption && selectedModel && (
                  <option value={selectedModel}>{selectedModel}</option>
                )}
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>

              <EffortSelector
                value={selectedEffort}
                onChange={setSelectedEffort}
                disabled={isRunning}
              />
            </div>

            {isRunning ? (
              <button
                type="button"
                onClick={() => void handleAbort()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d9655b]/18 hover:bg-[#d9655b]/28 text-[#f09c95] text-[12px] font-semibold transition-colors cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                Stopp
              </button>
            ) : (
              <button
                id="btn-send-coordinator"
                type="submit"
                disabled={submitting || !prompt.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-40 text-[#141413] text-[12.5px] font-semibold transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Senden
              </button>
            )}
          </div>
        </div>
      </form>
    </main>
  );
}
