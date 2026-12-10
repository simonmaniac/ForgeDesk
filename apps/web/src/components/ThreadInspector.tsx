import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderSearch,
  GitBranch,
  Github,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  Server,
  Square,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  PERMISSION_PROFILES,
  type EffortLevel,
  type ModelDefinition,
  type PermissionProfile,
  type ProjectContextFilesDto,
  type ProjectDto,
  type TargetKind,
  type ThreadDto,
  type ThreadEventDto,
} from '@forgedesk/shared';
import { api, type PathValidationResult } from '../api/client';
import { EffortSelector } from './EffortSelector';
import { FolderPickerModal } from './FolderPickerModal';
import {
  formatTokens,
  formatUsd,
  PERMISSION_PROFILE_META,
  THREAD_STATUS_META,
} from './format';
import { GitHubRepoModal } from './GitHubRepoModal';

interface ThreadInspectorProps {
  project: ProjectDto | null;
  threads: ThreadDto[];
  selectedThread: ThreadDto | null;
  events: ThreadEventDto[];
  streamingText: string;
  streamingThinking: string;
  models: ModelDefinition[];
  activeTab: 'threads' | 'context';
  onTabChange: (tab: 'threads' | 'context') => void;
  onSelectThread: (threadId: string) => void;
  onThreadDeleted: (threadId: string) => void;
  onProjectUpdated: (project: ProjectDto) => void;
}

function summarizeToolInput(toolName: string, rawContent: string): string {
  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    if (typeof parsed.command === 'string') return parsed.command;
    if (typeof parsed.file_path === 'string') return parsed.file_path;
    if (typeof parsed.path === 'string') return parsed.path;
    if (typeof parsed.pattern === 'string') return parsed.pattern;
    if (typeof parsed.query === 'string') return parsed.query;
    const keys = Object.keys(parsed);
    if (keys.length === 0) return toolName;
    const firstVal = parsed[keys[0]!];
    return typeof firstVal === 'string' ? firstVal.slice(0, 90) : keys.join(', ');
  } catch {
    return rawContent.slice(0, 90);
  }
}

function FormattedMessage({ text }: { text: string }) {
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
    <div className="space-y-2.5 text-[13px] leading-relaxed text-[#eceae4]">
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

function CollapsibleToolCard({
  toolEvent,
  resultEvent,
  threadRunning,
}: {
  toolEvent: ThreadEventDto;
  resultEvent?: ThreadEventDto;
  threadRunning: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toolName = toolEvent.title || 'Tool';
  const summary = summarizeToolInput(toolName, toolEvent.content);
  const isError = Boolean(resultEvent?.metadata?.isError);
  const isPending = !resultEvent && threadRunning;

  return (
    <div className="rounded-lg bg-[#1a1917] border border-white/[0.08] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center gap-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#8a867e] shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[#8a867e] shrink-0" />
        )}
        <Wrench className="w-3.5 h-3.5 text-[#d97757] shrink-0" />
        <span className="text-[12px] font-semibold font-mono text-[#eceae4] shrink-0">
          {toolName}
        </span>
        <span className="text-[11.5px] font-mono text-[#8f8b83] truncate flex-1">{summary}</span>
        {isPending ? (
          <Loader2 className="w-3.5 h-3.5 text-[#d97757] animate-spin shrink-0" />
        ) : resultEvent ? (
          isError ? (
            <AlertCircle className="w-3.5 h-3.5 text-[#d9655b] shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#5ea87d] shrink-0" />
          )
        ) : null}
      </button>

      {open && (
        <div className="border-t border-white/[0.07] divide-y divide-white/[0.06] bg-[#131312]">
          <div className="p-2.5">
            <div className="text-[10.5px] uppercase tracking-wider text-[#76726a] mb-1">
              Parameter
            </div>
            <pre className="text-[11.5px] font-mono text-[#c5c1b8] overflow-x-auto max-h-48 whitespace-pre-wrap break-all">
              {toolEvent.content}
            </pre>
          </div>
          {resultEvent && (
            <div className="p-2.5">
              <div
                className={`text-[10.5px] uppercase tracking-wider mb-1 ${
                  isError ? 'text-[#e37d74]' : 'text-[#6bb88b]'
                }`}
              >
                {isError ? 'Fehlerausgabe' : 'Ausgabe'}
              </div>
              <pre className="text-[11.5px] font-mono text-[#d4d0c7] overflow-x-auto max-h-64 whitespace-pre-wrap break-words">
                {resultEvent.content}
              </pre>
            </div>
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
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[11.5px] text-[#9b978e] hover:text-[#eceae4] cursor-pointer"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Brain className="w-3.5 h-3.5 text-[#9b978e]" />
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

export function ThreadInspector({
  project,
  threads,
  selectedThread,
  events,
  streamingText,
  streamingThinking,
  models,
  activeTab,
  onTabChange,
  onSelectThread,
  onThreadDeleted,
  onProjectUpdated,
}: ThreadInspectorProps) {
  const [steerPrompt, setSteerPrompt] = useState('');
  const [steerModel, setSteerModel] = useState('');
  const [steerEffort, setSteerEffort] = useState<EffortLevel>('medium');
  const [steering, setSteering] = useState(false);
  const [steerError, setSteerError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Target form state (Kontext tab)
  const [targetLabel, setTargetLabel] = useState('');
  const [targetKind, setTargetKind] = useState<TargetKind>('local_folder');
  const [targetPath, setTargetPath] = useState('');
  const [pathInfo, setPathInfo] = useState<PathValidationResult | null>(null);
  const [addingTarget, setAddingTarget] = useState(false);
  const [pickingNativeTarget, setPickingNativeTarget] = useState(false);
  const [targetBrowserOpen, setTargetBrowserOpen] = useState(false);
  const [targetGithubOpen, setTargetGithubOpen] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);

  // INSTRUCTIONS.md & MEMORY.md state
  const [contextFiles, setContextFiles] = useState<ProjectContextFilesDto | null>(null);
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [savingContext, setSavingContext] = useState<'instructions' | 'memory' | null>(null);
  const [contextSavedMsg, setContextSavedMsg] = useState<string | null>(null);

  const streamEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedThread) {
      setSteerModel(selectedThread.model);
      setSteerEffort(selectedThread.effort || 'medium');
      setSteerError(null);
    }
  }, [selectedThread?.id, selectedThread?.model, selectedThread?.effort]);

  // Load INSTRUCTIONS.md & MEMORY.md when entering Kontext tab or switching project
  useEffect(() => {
    if (!project || activeTab !== 'context') return;
    void (async () => {
      try {
        const files = await api.getContextFiles(project.id);
        setContextFiles(files);
        setInstructionsDraft(files.instructions);
        setMemoryDraft(files.memory);
        setContextSavedMsg(null);
      } catch {
        // Ignore
      }
    })();
  }, [project?.id, activeTab]);

  // Live elapsed timer while thread is running
  useEffect(() => {
    if (selectedThread?.status !== 'running') {
      setElapsedSec(0);
      return;
    }
    const startMs = new Date(selectedThread.updatedAt).getTime();
    const tick = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [selectedThread?.id, selectedThread?.status, selectedThread?.updatedAt]);

  // Auto-scroll live stream
  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [events.length, streamingText, streamingThinking]);

  const pairedStream = useMemo(() => {
    const resultByToolId = new Map<string, ThreadEventDto>();
    const consumedResultIds = new Set<string>();

    for (const ev of events) {
      if (ev.type === 'tool_result' && typeof ev.metadata?.toolUseId === 'string') {
        resultByToolId.set(ev.metadata.toolUseId, ev);
      }
    }

    const items: Array<{ event: ThreadEventDto; toolResult?: ThreadEventDto }> = [];
    for (const ev of events) {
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
  }, [events]);

  const handleSteer = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!selectedThread || !steerPrompt.trim()) return;

    setSteering(true);
    setSteerError(null);
    try {
      await api.steerThread(selectedThread.id, {
        prompt: steerPrompt.trim(),
        model: steerModel || selectedThread.model,
        effort: steerEffort,
      });
      setSteerPrompt('');
    } catch (err) {
      setSteerError(err instanceof Error ? err.message : 'Steuerung fehlgeschlagen.');
    } finally {
      setSteering(false);
    }
  };

  const handleSteerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSteer();
    }
  };

  const handleAbort = async () => {
    if (!selectedThread) return;
    try {
      await api.abortThread(selectedThread.id);
    } catch {
      // Ignore
    }
  };

  const handleDeleteThread = async () => {
    if (!selectedThread) return;
    try {
      await api.deleteThread(selectedThread.id);
      onThreadDeleted(selectedThread.id);
    } catch {
      // Ignore
    }
  };

  const handleValidateTargetPath = async (overridePath?: string) => {
    const raw = (overridePath ?? targetPath).trim();
    if (overridePath !== undefined) {
      setTargetPath(raw);
    }
    if (!raw || targetKind === 'infra_context' || targetKind === 'mcp_server') {
      setPathInfo(null);
      return;
    }
    try {
      const info = await api.validatePath(raw);
      setPathInfo(info);
      if (!targetLabel.trim() && info.suggestedLabel) {
        setTargetLabel(info.suggestedLabel);
      }
    } catch {
      setPathInfo(null);
    }
  };

  const handlePickNativeTarget = async () => {
    setPickingNativeTarget(true);
    setTargetError(null);
    try {
      const res = await api.pickFolderNative(targetPath || undefined);
      if (res.path) {
        setTargetKind('local_folder');
        await handleValidateTargetPath(res.path);
      } else if (!res.supported) {
        setTargetBrowserOpen(true);
      }
    } catch {
      setTargetBrowserOpen(true);
    } finally {
      setPickingNativeTarget(false);
    }
  };

  const handleAddTarget = async (e: FormEvent) => {
    e.preventDefault();
    if (!project || !targetPath.trim()) return;
    setAddingTarget(true);
    setTargetError(null);
    try {
      await api.addTarget(project.id, {
        label: targetLabel.trim() || pathInfo?.suggestedLabel || targetPath.trim(),
        kind: pathInfo?.isGitRepo ? 'git_repo' : targetKind,
        path: targetPath.trim(),
        repoSlug: pathInfo?.detectedRepoSlug ?? null,
        isDefault: project.targets.length === 0,
      });
      setTargetLabel('');
      setTargetPath('');
      setPathInfo(null);
      const updated = (await api.listProjects()).projects.find((p) => p.id === project.id);
      if (updated) onProjectUpdated(updated);
    } catch (err) {
      setTargetError(err instanceof Error ? err.message : 'Ziel konnte nicht hinzugefügt werden.');
    } finally {
      setAddingTarget(false);
    }
  };

  const handleRemoveTarget = async (targetId: string) => {
    if (!project) return;
    try {
      await api.removeTarget(project.id, targetId);
      const updated = (await api.listProjects()).projects.find((p) => p.id === project.id);
      if (updated) onProjectUpdated(updated);
    } catch {
      // Ignore
    }
  };

  const handleChangePermissionProfile = async (profile: PermissionProfile) => {
    if (!project) return;
    try {
      const updated = await api.updateProject(project.id, { permissionProfile: profile });
      onProjectUpdated(updated);
    } catch {
      // Ignore
    }
  };

  const handleSaveContextFile = async (which: 'instructions' | 'memory') => {
    if (!project) return;
    setSavingContext(which);
    setContextSavedMsg(null);
    try {
      const updated =
        which === 'instructions'
          ? await api.saveInstructions(project.id, instructionsDraft)
          : await api.saveMemory(project.id, memoryDraft);
      setContextFiles(updated);
      setContextSavedMsg(
        which === 'instructions' ? 'INSTRUCTIONS.md gespeichert' : 'MEMORY.md gespeichert',
      );
    } finally {
      setSavingContext(null);
    }
  };

  const hasSteerModelOption = models.some((m) => m.id === steerModel);

  return (
    <section className="w-[46%] min-w-[420px] max-w-[740px] h-full bg-[#161614] flex flex-col overflow-hidden">
      {/* Top Tabs */}
      <div className="px-4 h-12 border-b border-white/[0.08] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTabChange('threads')}
            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
              activeTab === 'threads'
                ? 'bg-[#262522] text-[#f2f0ea]'
                : 'text-[#8f8b83] hover:text-[#eceae4]'
            }`}
          >
            Threads ({threads.length})
          </button>
          <button
            type="button"
            onClick={() => onTabChange('context')}
            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
              activeTab === 'context'
                ? 'bg-[#262522] text-[#f2f0ea]'
                : 'text-[#8f8b83] hover:text-[#eceae4]'
            }`}
          >
            Kontext (MEMORY / Repos)
          </button>
        </div>
      </div>

      {/* TAB 1: THREADS + INSPECTOR */}
      {activeTab === 'threads' ? (
        <>
          {/* Compact Thread Switcher Strip */}
          {threads.length > 0 && (
            <div className="px-3 py-2 border-b border-white/[0.08] bg-[#141413] flex items-center gap-1.5 overflow-x-auto shrink-0">
              {threads.map((t) => {
                const active = t.id === selectedThread?.id;
                const meta = THREAD_STATUS_META[t.status];
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectThread(t.id)}
                    title={`${t.title} · ${meta.label} · ${formatUsd(t.totalCostUsd)}`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] border transition-colors shrink-0 max-w-[210px] cursor-pointer ${
                      active
                        ? 'bg-[#252420] border-[#d97757]/50 text-[#f4f2ec]'
                        : 'bg-[#1a1917] hover:bg-[#21201d] border-white/[0.07] text-[#a8a49b]'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
                    <span className="truncate font-medium">{t.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {!selectedThread ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center">
              <div className="max-w-xs space-y-2">
                <Terminal className="w-6 h-6 mx-auto text-[#6d6962]" />
                <p className="text-[13.5px] font-medium text-[#b5b1a8]">Noch keine Worker-Threads</p>
                <p className="text-[12px] text-[#76726a] leading-relaxed">
                  Schreib einfach links mit dem Koordinator. Sobald eine größere oder schreibende
                  Aufgabe ansteht, startet er hier automatisch einen Thread mit Live-Tool-Ausgaben.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Thread Sub-Header */}
              <div className="px-4 py-3 border-b border-white/[0.07] bg-[#191816] shrink-0 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          THREAD_STATUS_META[selectedThread.status].dotClass
                        }`}
                      />
                      <h3 className="text-[14px] font-semibold text-[#f4f2ec] truncate">
                        {selectedThread.title}
                      </h3>
                    </div>
                    <div className="mt-1 flex items-center gap-2 flex-wrap text-[11px] text-[#7c7870]">
                      {selectedThread.branchName && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#5ea87d]/12 text-[#7cc89c] font-mono">
                          <GitBranch className="w-3 h-3" />
                          {selectedThread.branchName}
                        </span>
                      )}
                      {selectedThread.workingDirectory && (
                        <span className="font-mono truncate max-w-[320px]">
                          {selectedThread.workingDirectory}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedThread.status === 'running' ? (
                      <>
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#d97757]/15 text-[#e68a6b] text-[11.5px] font-mono">
                          <Clock className="w-3 h-3" />
                          {elapsedSec}s
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleAbort()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#d9655b]/15 hover:bg-[#d9655b]/25 text-[#e88c84] text-[11.5px] font-medium cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          Stopp
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleDeleteThread()}
                        title="Thread & ggf. Worktree löschen"
                        className="p-1.5 rounded-md text-[#7c7870] hover:text-[#e37d74] hover:bg-[#d9655b]/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap text-[11px] text-[#8f8b83]">
                  <span className="font-mono text-[#d8d5ce]">
                    {formatUsd(selectedThread.totalCostUsd)}
                  </span>
                  <span>·</span>
                  <span className="font-mono">
                    In {formatTokens(selectedThread.totalInputTokens)} / Out{' '}
                    {formatTokens(selectedThread.totalOutputTokens)}
                  </span>
                  {selectedThread.totalCacheReadTokens > 0 && (
                    <>
                      <span>·</span>
                      <span className="font-mono text-[#6bb88b]">
                        Cache {formatTokens(selectedThread.totalCacheReadTokens)}
                      </span>
                    </>
                  )}
                  {selectedThread.externalSessionId && (
                    <>
                      <span>·</span>
                      <span
                        className="inline-flex items-center gap-1 font-mono text-[#7c7870]"
                        title={selectedThread.externalSessionId}
                      >
                        <RefreshCw className="w-3 h-3 text-[#6bb88b]" />
                        {selectedThread.externalSessionId.slice(0, 8)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Live Activity Stream */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                {pairedStream.map(({ event, toolResult }) => {
                  if (event.type === 'user_message') {
                    return (
                      <div
                        key={event.id}
                        className="rounded-xl bg-[#242320] border border-white/[0.08] px-3.5 py-2.5"
                      >
                        <div className="flex items-center justify-between text-[10.5px] text-[#8f8b83] mb-1">
                          <span className="font-medium text-[#d97757]">Auftrag</span>
                          <span>{event.title ?? 'Nachricht'}</span>
                        </div>
                        <div className="text-[13px] text-[#f2f0ea] whitespace-pre-wrap break-words">
                          {event.content}
                        </div>
                      </div>
                    );
                  }

                  if (event.type === 'thinking') {
                    return <CollapsibleThinking key={event.id} content={event.content} />;
                  }

                  if (event.type === 'tool_use') {
                    return (
                      <CollapsibleToolCard
                        key={event.id}
                        toolEvent={event}
                        resultEvent={toolResult}
                        threadRunning={selectedThread.status === 'running'}
                      />
                    );
                  }

                  if (event.type === 'tool_result') {
                    return (
                      <div
                        key={event.id}
                        className="rounded-lg bg-[#131312] border border-white/[0.07] p-2.5 text-[11.5px] font-mono text-[#c5c1b8] whitespace-pre-wrap"
                      >
                        {event.content}
                      </div>
                    );
                  }

                  if (event.type === 'assistant_message') {
                    return (
                      <div
                        key={event.id}
                        className="rounded-xl bg-[#1b1a18] border border-white/[0.06] px-3.5 py-3"
                      >
                        <FormattedMessage text={event.content} />
                      </div>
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
                        className="flex items-center gap-2 text-[11px] font-mono text-[#7c7870] py-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#5ea87d] shrink-0" />
                        <span>{event.content}</span>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={event.id}
                      className="text-[11.5px] text-[#8a867e] flex items-center gap-2 px-1"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#7c7870] shrink-0" />
                      <span>
                        {event.title ? (
                          <strong className="text-[#b5b1a8]">{event.title}: </strong>
                        ) : null}
                        {event.content}
                      </span>
                    </div>
                  );
                })}

                {streamingThinking && (
                  <div className="rounded-lg bg-[#191816] border border-white/[0.06] px-3 py-2 text-[12px] text-[#8f8b83]">
                    <div className="flex items-center gap-1.5 mb-1 text-[11px] text-[#a8a49b]">
                      <Brain className="w-3.5 h-3.5 animate-pulse" />
                      Denkt nach…
                    </div>
                    <div className="whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {streamingThinking}
                    </div>
                  </div>
                )}

                {streamingText && (
                  <div className="rounded-xl bg-[#1b1a18] border border-[#d97757]/25 px-3.5 py-3">
                    <FormattedMessage text={streamingText} />
                  </div>
                )}

                {selectedThread.status === 'running' && !streamingText && (
                  <div className="flex items-center gap-2 text-[12px] text-[#a8a49b] py-1">
                    <Loader2 className="w-3.5 h-3.5 text-[#d97757] animate-spin" />
                    <span>Worker-Thread arbeitet im Verzeichnis…</span>
                  </div>
                )}

                <div ref={streamEndRef} />
              </div>

              {/* Bottom Steer Input with Model + Effort Selector */}
              <form
                onSubmit={handleSteer}
                className="p-3.5 border-t border-white/[0.08] bg-[#191816] space-y-2 shrink-0"
              >
                {steerError && (
                  <div className="p-2 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[11.5px] text-[#e88c84]">
                    {steerError}
                  </div>
                )}

                <div className="rounded-xl bg-[#141413] border border-white/[0.1] focus-within:border-[#d97757]/55 transition-colors">
                  <textarea
                    id="input-steer-thread"
                    rows={2}
                    value={steerPrompt}
                    onChange={(e) => setSteerPrompt(e.target.value)}
                    onKeyDown={handleSteerKeyDown}
                    disabled={selectedThread.status === 'running'}
                    placeholder={
                      selectedThread.status === 'running'
                        ? 'Thread läuft… (Stopp zum Abbrechen)'
                        : 'Diesen Thread direkt steuern… (Enter zum Senden)'
                    }
                    className="w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-[12.5px] text-[#f2f0ea] placeholder:text-[#6d6962] focus:outline-none disabled:opacity-50"
                  />
                  <div className="px-2.5 pb-2 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <select
                        value={steerModel}
                        onChange={(e) => setSteerModel(e.target.value)}
                        disabled={selectedThread.status === 'running'}
                        className="bg-[#1d1c1a] border border-white/[0.08] rounded-md px-2 py-1 text-[11px] text-[#cfcbb8] disabled:opacity-50 max-w-[160px]"
                      >
                        {!hasSteerModelOption && steerModel && (
                          <option value={steerModel}>{steerModel}</option>
                        )}
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>

                      <EffortSelector
                        value={steerEffort}
                        onChange={setSteerEffort}
                        disabled={selectedThread.status === 'running'}
                      />
                    </div>

                    <button
                      id="btn-steer-thread"
                      type="submit"
                      disabled={
                        steering || selectedThread.status === 'running' || !steerPrompt.trim()
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-40 text-[#141413] text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Senden
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </>
      ) : (
        /* TAB 2: KONTEXT (REPOS, INSTRUCTIONS.md, MEMORY.md & PERMISSION PROFILE) */
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {!project ? (
            <p className="text-[12.5px] text-[#7c7870]">Bitte wähle zuerst ein Projekt aus.</p>
          ) : (
            <>
              {/* INSTRUCTIONS.md & MEMORY.md Editors */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[#7c7870]">
                    Geteilter Projektkontext (Koordinator & Threads)
                  </h3>
                  {contextSavedMsg && (
                    <span className="text-[11px] text-[#7cc89c]">{contextSavedMsg}</span>
                  )}
                </div>

                {/* INSTRUCTIONS.md */}
                <div className="rounded-xl bg-[#1b1a18] border border-white/[0.08] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#f2f0ea]">
                      <FileText className="w-3.5 h-3.5 text-[#d97757]" />
                      INSTRUCTIONS.md
                    </span>
                    <button
                      type="button"
                      disabled={
                        savingContext === 'instructions' ||
                        instructionsDraft === contextFiles?.instructions
                      }
                      onClick={() => void handleSaveContextFile('instructions')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#2a2925] hover:bg-[#35342f] disabled:opacity-40 text-[11px] text-[#eceae4] cursor-pointer"
                    >
                      <Save className="w-3 h-3" />
                      Speichern
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={instructionsDraft}
                    onChange={(e) => setInstructionsDraft(e.target.value)}
                    placeholder="Feste Spielregeln, Coding-Conventions, Infrastruktur-Hinweise..."
                    className="w-full bg-[#141413] border border-white/[0.08] focus:border-[#d97757]/55 focus:outline-none rounded-lg p-2.5 text-[12px] font-mono text-[#dcd9d0] leading-relaxed"
                  />
                </div>

                {/* MEMORY.md */}
                <div className="rounded-xl bg-[#1b1a18] border border-white/[0.08] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#f2f0ea]">
                      <BookOpen className="w-3.5 h-3.5 text-[#6bb88b]" />
                      MEMORY.md
                    </span>
                    <button
                      type="button"
                      disabled={
                        savingContext === 'memory' || memoryDraft === contextFiles?.memory
                      }
                      onClick={() => void handleSaveContextFile('memory')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#2a2925] hover:bg-[#35342f] disabled:opacity-40 text-[11px] text-[#eceae4] cursor-pointer"
                    >
                      <Save className="w-3 h-3" />
                      Speichern
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={memoryDraft}
                    onChange={(e) => setMemoryDraft(e.target.value)}
                    placeholder="Lebendes Projektwissen – wird auch automatisch vom Koordinator gepflegt..."
                    className="w-full bg-[#141413] border border-white/[0.08] focus:border-[#d97757]/55 focus:outline-none rounded-lg p-2.5 text-[12px] font-mono text-[#dcd9d0] leading-relaxed"
                  />
                </div>
              </div>

              {/* Targets List */}
              <div className="space-y-2.5">
                <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[#7c7870]">
                  Verknüpfte Ordner, Repos & Infra-Ziele
                </h3>

                {project.targets.length === 0 ? (
                  <p className="text-[12.5px] text-[#8a867e] p-3.5 rounded-lg bg-[#1c1b19] border border-white/[0.07]">
                    Noch keine Ziele verknüpft. Füge unten einen lokalen Ordner oder ein Git-Repo
                    hinzu.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {project.targets.map((target) => (
                      <div
                        key={target.id}
                        className="p-3 rounded-lg bg-[#1c1b19] border border-white/[0.08] flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex items-start gap-2.5">
                          <div className="mt-0.5 shrink-0">
                            {target.kind === 'git_repo' ? (
                              <FolderGit2 className="w-4 h-4 text-[#d97757]" />
                            ) : target.kind === 'infra_context' ? (
                              <Server className="w-4 h-4 text-[#8db3d9]" />
                            ) : (
                              <Folder className="w-4 h-4 text-[#a8a49b]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-medium text-[#f2f0ea]">
                                {target.label}
                              </span>
                              {target.isDefault && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#d97757]/15 text-[#e68a6b]">
                                  Standard
                                </span>
                              )}
                              {target.exists === false && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#d9655b]/15 text-[#e88c84]">
                                  Pfad fehlt
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] font-mono text-[#8a867e] break-all mt-0.5">
                              {target.path}
                            </p>
                            {target.repoSlug && (
                              <p className="text-[11px] font-mono text-[#6bb88b] mt-0.5">
                                GitHub: {target.repoSlug}
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleRemoveTarget(target.id)}
                          title="Verknüpfung entfernen"
                          className="p-1.5 rounded-md text-[#7c7870] hover:text-[#e37d74] hover:bg-[#d9655b]/10 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add Target Form */}
              <form
                onSubmit={handleAddTarget}
                className="p-3.5 rounded-xl bg-[#1b1a18] border border-white/[0.08] space-y-3"
              >
                <div className="text-[12.5px] font-medium text-[#eceae4]">
                  Neues Ziel verknüpfen
                </div>
                {targetError && (
                  <div className="p-2 rounded bg-[#d9655b]/12 text-[11.5px] text-[#e88c84]">
                    {targetError}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={targetKind}
                    onChange={(e) => setTargetKind(e.target.value as TargetKind)}
                    className="bg-[#141413] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12px] text-[#eceae4]"
                  >
                    <option value="local_folder">Lokaler Ordner / Git-Repo</option>
                    <option value="infra_context">Infra-Kontext (Hyper-V / SSH)</option>
                  </select>

                  <input
                    type="text"
                    value={targetLabel}
                    onChange={(e) => setTargetLabel(e.target.value)}
                    placeholder="Bezeichnung (z. B. Frontend-Repo)"
                    className="bg-[#141413] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12px] text-[#eceae4] placeholder:text-[#66625b]"
                  />
                </div>

                {targetKind !== 'infra_context' && (
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePickNativeTarget()}
                      disabled={pickingNativeTarget}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[11.5px] text-[#f2f0ea] cursor-pointer disabled:opacity-50"
                    >
                      {pickingNativeTarget ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[#d97757]" />
                      ) : (
                        <FolderOpen className="w-3 h-3 text-[#d97757]" />
                      )}
                      Ordner…
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetBrowserOpen(true)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[11.5px] text-[#eceae4] cursor-pointer"
                    >
                      <FolderSearch className="w-3 h-3 text-[#a8a49b]" />
                      Browser
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetGithubOpen(true)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[11.5px] text-[#f2f0ea] cursor-pointer"
                    >
                      <Github className="w-3 h-3 text-[#6bb88b]" />
                      GitHub
                    </button>
                  </div>
                )}

                <input
                  type="text"
                  required
                  value={targetPath}
                  onChange={(e) => {
                    setTargetPath(e.target.value);
                    setPathInfo(null);
                  }}
                  onBlur={() => void handleValidateTargetPath()}
                  placeholder={
                    targetKind === 'infra_context'
                      ? 'z. B. Hyper-V Host WIN-LAB01 · NAT-Switch LabNet'
                      : 'Gewählter Pfad erscheint hier (oder direkt einfügen)'
                  }
                  className="w-full bg-[#141413] border border-white/[0.1] rounded-lg px-3 py-2 text-[12px] font-mono text-[#eceae4] placeholder:text-[#66625b]"
                />

                {pathInfo && (
                  <div
                    className={`text-[11.5px] flex items-center gap-1.5 ${
                      pathInfo.exists && pathInfo.isDirectory
                        ? 'text-[#6bb88b]'
                        : 'text-[#e0a853]'
                    }`}
                  >
                    {pathInfo.exists && pathInfo.isDirectory ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Gültiger Ordner
                          {pathInfo.isGitRepo ? ' · Git-Repo erkannt' : ''}
                          {pathInfo.detectedRepoSlug ? ` (${pathInfo.detectedRepoSlug})` : ''}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Pfad wurde lokal nicht als Verzeichnis gefunden.</span>
                      </>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={addingTarget || !targetPath.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#2a2925] hover:bg-[#35342f] disabled:opacity-40 text-[12px] font-medium text-[#eceae4] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingTarget ? 'Verknüpfe…' : 'Ziel hinzufügen'}
                </button>
              </form>

              {/* Permission Profile Quick Switcher */}
              <div className="space-y-2">
                <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[#7c7870]">
                  Sicherheits- & Berechtigungsprofil
                </h3>
                <div className="space-y-1.5">
                  {PERMISSION_PROFILES.map((prof) => {
                    const meta = PERMISSION_PROFILE_META[prof];
                    const active = project.permissionProfile === prof;
                    return (
                      <button
                        key={prof}
                        type="button"
                        onClick={() => void handleChangePermissionProfile(prof)}
                        className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#22211e] border-[#d97757]/50'
                            : 'bg-[#1a1917] hover:bg-[#201f1d] border-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[12.5px] font-medium text-[#f2f0ea]">
                            {meta.label}
                          </span>
                          {active && (
                            <span className="text-[10.5px] font-medium text-[#d97757]">Aktiv</span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-[#8a867e] mt-0.5 leading-snug">
                          {meta.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {targetBrowserOpen && (
        <FolderPickerModal
          initialPath={targetPath || undefined}
          onSelect={(picked) => {
            setTargetKind('local_folder');
            void handleValidateTargetPath(picked);
          }}
          onClose={() => setTargetBrowserOpen(false)}
        />
      )}

      {targetGithubOpen && (
        <GitHubRepoModal
          onSelected={({ localPath, repoName }) => {
            setTargetKind('git_repo');
            if (!targetLabel.trim()) setTargetLabel(repoName);
            void handleValidateTargetPath(localPath);
          }}
          onClose={() => setTargetGithubOpen(false)}
        />
      )}
    </section>
  );
}
