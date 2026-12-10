import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Clock,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderSearch,
  GitBranch,
  Github,
  Loader2,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Server,
  Square,
  Terminal,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  PERMISSION_PROFILES,
  type AttachmentDto,
  type EffortLevel,
  type ModelDefinition,
  type PermissionProfile,
  type ProjectContextFilesDto,
  type ProjectDto,
  type TargetKind,
  type ThreadDto,
  type ThreadEventDto,
  type ThreadStatus,
} from '@forgedesk/shared';
import { api, type PathValidationResult } from '../api/client';
import { ActivityGroup, groupEventsForDisplay } from './ActivityGroup';
import {
  ComposerAttachments,
  extractAttachmentsFromMetadata,
  MessageAttachments,
  uploadFilesToProject,
} from './AttachmentList';
import { EffortSelector } from './EffortSelector';
import { FolderPickerModal } from './FolderPickerModal';
import {
  formatShortRelativeTime,
  formatTokens,
  formatUsd,
  PERMISSION_PROFILE_META,
  THREAD_STATUS_META,
} from './format';
import { GitHubRepoModal } from './GitHubRepoModal';
import { MarkdownContent } from './MarkdownContent';

type ThreadGroupKey = 'active' | 'waiting' | 'idle' | 'resolved';
type ThreadFilterKey = 'all' | ThreadGroupKey;

interface ThreadInspectorProps {
  width: number;
  project: ProjectDto | null;
  threads: ThreadDto[];
  selectedThread: ThreadDto | null;
  events: ThreadEventDto[];
  streamingText: string;
  streamingThinking: string;
  models: ModelDefinition[];
  activeTab: 'threads' | 'context';
  onTabChange: (tab: 'threads' | 'context') => void;
  onSelectThread: (threadId: string | null) => void;
  onThreadUpdated: (thread: ThreadDto) => void;
  onThreadDeleted: (threadId: string) => void;
  onProjectUpdated: (project: ProjectDto) => void;
}

export function ThreadInspector({
  width,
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
  onThreadUpdated,
  onThreadDeleted,
  onProjectUpdated,
}: ThreadInspectorProps) {
  const [steerPrompt, setSteerPrompt] = useState('');
  const [steerAttachments, setSteerAttachments] = useState<AttachmentDto[]>([]);
  const [steerUploading, setSteerUploading] = useState(false);
  const [steerDragOver, setSteerDragOver] = useState(false);
  const [steerModel, setSteerModel] = useState('');
  const [steerEffort, setSteerEffort] = useState<EffortLevel>('medium');
  const [steering, setSteering] = useState(false);
  const [steerError, setSteerError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Thread overview search, filter & collapsible group state
  const [threadSearch, setThreadSearch] = useState('');
  const [threadFilter, setThreadFilter] = useState<ThreadFilterKey>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<ThreadGroupKey, boolean>>({
    active: false,
    waiting: false,
    idle: false,
    resolved: true,
  });
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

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
  const [targetFeedback, setTargetFeedback] = useState<string | null>(null);

  // INSTRUCTIONS.md & MEMORY.md state
  const [contextFiles, setContextFiles] = useState<ProjectContextFilesDto | null>(null);
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [savingContext, setSavingContext] = useState<'instructions' | 'memory' | null>(null);
  const [contextSavedMsg, setContextSavedMsg] = useState<string | null>(null);

  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const steerFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (selectedThread) {
      setSteerModel(selectedThread.model);
      setSteerEffort(selectedThread.effort || 'medium');
      setSteerError(null);
      setSteerAttachments([]);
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

  const groupedBlocks = useMemo(() => groupEventsForDisplay(events), [events]);

  const handleSteerAttachFiles = async (fileList: File[]) => {
    if (!project || fileList.length === 0) return;
    setSteerUploading(true);
    setSteerError(null);
    try {
      const uploaded = await uploadFilesToProject(project.id, fileList.slice(0, 6));
      setSteerAttachments((prev) => [...prev, ...uploaded].slice(0, 10));
    } catch (err) {
      setSteerError(err instanceof Error ? err.message : 'Anhang konnte nicht hochgeladen werden.');
    } finally {
      setSteerUploading(false);
    }
  };

  const handleSteerPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleSteerAttachFiles(files);
    }
  };

  const handleSteerDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setSteerDragOver(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length > 0) {
      void handleSteerAttachFiles(files);
    }
  };

  const handleSteer = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!selectedThread || (!steerPrompt.trim() && steerAttachments.length === 0) || steerUploading) {
      return;
    }

    const finalPrompt = steerPrompt.trim() || 'Siehe angehängte Datei(en).';

    setSteering(true);
    setSteerError(null);
    try {
      await api.steerThread(selectedThread.id, {
        prompt: finalPrompt,
        model: steerModel || selectedThread.model,
        effort: steerEffort,
        attachments: steerAttachments.length > 0 ? steerAttachments : undefined,
      });
      setSteerPrompt('');
      setSteerAttachments([]);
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

  const handleUpdateThreadStatus = async (threadId: string, status: ThreadStatus) => {
    setUpdatingStatusId(threadId);
    try {
      const updated = await api.updateThread(threadId, { status });
      onThreadUpdated(updated);
    } catch (err) {
      setSteerError(err instanceof Error ? err.message : 'Status konnte nicht geändert werden.');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const toggleGroupCollapsed = (group: ThreadGroupKey) => {
    setCollapsedGroups((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  // Bucket threads into Claude-style status groups
  const groupedThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    const matchesSearch = (t: ThreadDto) => {
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.statusSummary ?? '').toLowerCase().includes(q) ||
        (t.branchName ?? '').toLowerCase().includes(q)
      );
    };

    const buckets: Record<ThreadGroupKey, ThreadDto[]> = {
      active: [],
      waiting: [],
      idle: [],
      resolved: [],
    };

    for (const t of threads) {
      if (!matchesSearch(t)) continue;
      if (t.status === 'running' || t.status === 'queued') {
        buckets.active.push(t);
      } else if (t.status === 'waiting_for_user' || t.status === 'failed') {
        buckets.waiting.push(t);
      } else if (t.status === 'completed' || t.status === 'archived') {
        buckets.resolved.push(t);
      } else {
        buckets.idle.push(t);
      }
    }

    return buckets;
  }, [threads, threadSearch]);

  const counts = useMemo(() => {
    let active = 0;
    let waiting = 0;
    let idle = 0;
    let resolved = 0;
    for (const t of threads) {
      if (t.status === 'running' || t.status === 'queued') active += 1;
      else if (t.status === 'waiting_for_user' || t.status === 'failed') waiting += 1;
      else if (t.status === 'completed' || t.status === 'archived') resolved += 1;
      else idle += 1;
    }
    return { active, waiting, idle, resolved, total: threads.length };
  }, [threads]);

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

  const addTargetDirectly = async (params: {
    path: string;
    label?: string;
    kind?: TargetKind;
    repoSlug?: string | null;
  }) => {
    if (!project || !params.path.trim()) return;
    setAddingTarget(true);
    setTargetError(null);
    setTargetFeedback(null);
    try {
      const rawPath = params.path.trim();
      let resolvedKind: TargetKind = params.kind ?? targetKind;
      let resolvedLabel = params.label?.trim() || targetLabel.trim();
      let resolvedRepoSlug = params.repoSlug ?? null;
      let normalizedForCompare = rawPath.toLowerCase();

      if (resolvedKind !== 'infra_context' && resolvedKind !== 'mcp_server') {
        try {
          const info = await api.validatePath(rawPath);
          normalizedForCompare = info.normalizedPath.toLowerCase();
          if (info.isGitRepo) resolvedKind = 'git_repo';
          if (!resolvedLabel && info.suggestedLabel) resolvedLabel = info.suggestedLabel;
          if (!resolvedRepoSlug && info.detectedRepoSlug) resolvedRepoSlug = info.detectedRepoSlug;
        } catch {
          // Proceed with provided path
        }
      }

      const duplicate = project.targets.find(
        (t) => t.path.trim().toLowerCase() === normalizedForCompare,
      );
      if (duplicate) {
        setTargetFeedback(`"${duplicate.label}" ist bereits mit diesem Projekt verknüpft.`);
        return;
      }

      const finalLabel = resolvedLabel || rawPath;
      await api.addTarget(project.id, {
        label: finalLabel,
        kind: resolvedKind,
        path: rawPath,
        repoSlug: resolvedRepoSlug,
        isDefault: project.targets.length === 0,
      });
      setTargetLabel('');
      setTargetPath('');
      setPathInfo(null);
      const updated = (await api.listProjects()).projects.find((p) => p.id === project.id);
      if (updated) onProjectUpdated(updated);
      setTargetFeedback(`"${finalLabel}" wurde direkt zum Projekt verknüpft.`);
    } catch (err) {
      setTargetError(err instanceof Error ? err.message : 'Ziel konnte nicht hinzugefügt werden.');
    } finally {
      setAddingTarget(false);
    }
  };

  const handlePickNativeTarget = async () => {
    setPickingNativeTarget(true);
    setTargetError(null);
    setTargetFeedback(null);
    try {
      const res = await api.pickFolderNative(targetPath || undefined);
      if (res.path) {
        await addTargetDirectly({ path: res.path, kind: 'local_folder' });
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
    await addTargetDirectly({
      path: targetPath.trim(),
      label: targetLabel.trim() || pathInfo?.suggestedLabel || targetPath.trim(),
      kind: pathInfo?.isGitRepo ? 'git_repo' : targetKind,
      repoSlug: pathInfo?.detectedRepoSlug ?? null,
    });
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

  const renderStatusIcon = (status: ThreadStatus, sizeClass = 'w-4 h-4') => {
    switch (status) {
      case 'running':
      case 'queued':
        return <Loader2 className={`${sizeClass} text-[#d97757] animate-spin shrink-0`} />;
      case 'waiting_for_user':
        return <AlertCircle className={`${sizeClass} text-[#e0a853] shrink-0`} />;
      case 'failed':
        return <AlertCircle className={`${sizeClass} text-[#d9655b] shrink-0`} />;
      case 'completed':
      case 'archived':
        return <CheckCircle2 className={`${sizeClass} text-[#5ea87d] shrink-0`} />;
      default:
        return <CircleDot className={`${sizeClass} text-[#8f8b83] shrink-0`} />;
    }
  };

  const hasSteerModelOption = models.some((m) => m.id === steerModel);

  const GROUP_SECTIONS: Array<{
    key: ThreadGroupKey;
    label: string;
    subtitle: string;
    accentClass: string;
  }> = [
    {
      key: 'active',
      label: 'Aktiv',
      subtitle: 'Arbeitet autonom',
      accentClass: 'text-[#e68a6b]',
    },
    {
      key: 'waiting',
      label: 'Wartet auf dich',
      subtitle: 'Rückfrage oder Prüfung',
      accentClass: 'text-[#f0c06c]',
    },
    {
      key: 'idle',
      label: 'Inaktiv',
      subtitle: 'Bereit für Folgeanweisung',
      accentClass: 'text-[#a8a49b]',
    },
    {
      key: 'resolved',
      label: 'Gelöst',
      subtitle: 'Abgeschlossen',
      accentClass: 'text-[#74bc91]',
    },
  ];

  const visibleSections = GROUP_SECTIONS.filter(
    (s) =>
      (threadFilter === 'all' || threadFilter === s.key) && groupedThreads[s.key].length > 0,
  );

  return (
    <section
      style={{ width }}
      className="shrink-0 h-full bg-[#161614] flex flex-col overflow-hidden"
    >
      {/* Top Tabs */}
      <div className="px-4 h-12 border-b border-white/[0.08] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'threads' && selectedThread) {
                onSelectThread(null);
              } else {
                onTabChange('threads');
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
              activeTab === 'threads'
                ? 'bg-[#262522] text-[#f2f0ea]'
                : 'text-[#8f8b83] hover:text-[#eceae4]'
            }`}
          >
            <span>Threads</span>
            {counts.waiting > 0 ? (
              <span
                title={`${counts.waiting} Thread(s) warten auf dich`}
                className="px-1.5 py-0.2 rounded-full bg-[#e0a853]/22 text-[#f3c674] text-[10.5px] font-semibold font-mono leading-tight"
              >
                {counts.waiting}
              </span>
            ) : counts.active > 0 ? (
              <span
                title={`${counts.active} Thread(s) arbeiten autonom`}
                className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-[#d97757]/20 text-[#f0a084] text-[10.5px] font-semibold font-mono leading-tight"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#d97757] animate-pulse" />
                {counts.active}
              </span>
            ) : (
              <span className="text-[#8f8b83] text-[11.5px] font-normal">({counts.total})</span>
            )}
            {counts.waiting > 0 && counts.active > 0 && (
              <span
                title={`${counts.active} Thread(s) arbeiten zusätzlich autonom`}
                className="w-1.5 h-1.5 rounded-full bg-[#d97757] animate-pulse"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange('context')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
              activeTab === 'context'
                ? 'bg-[#262522] text-[#f2f0ea]'
                : 'text-[#8f8b83] hover:text-[#eceae4]'
            }`}
          >
            <span>Kontext / Repos</span>
            {project && (
              <span className="text-[11px] font-mono text-[#8f8b83]">
                ({project.targets.length})
              </span>
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: THREADS OVERVIEW OR DETAIL INSPECTOR */}
      {activeTab === 'threads' ? (
        <>
          {!selectedThread ? (
            /* LEVEL 1: GROUPED THREADS OVERVIEW */
            threads.length === 0 ? (
              <div className="flex-1 flex items-center justify-center p-8 text-center">
                <div className="max-w-xs space-y-2">
                  <Terminal className="w-6 h-6 mx-auto text-[#6d6962]" />
                  <p className="text-[13.5px] font-medium text-[#b5b1a8]">
                    Noch keine Worker-Threads
                  </p>
                  <p className="text-[12px] text-[#76726a] leading-relaxed">
                    Schreib einfach links mit dem Koordinator. Sobald eine größere oder schreibende
                    Aufgabe ansteht, startet er hier automatisch einen Thread mit Live-Status.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col overflow-hidden">
                {/* Search & Quick Filter Bar */}
                <div className="px-3.5 pt-3 pb-2.5 border-b border-white/[0.07] bg-[#151513] space-y-2 shrink-0">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#76726a] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={threadSearch}
                      onChange={(e) => setThreadSearch(e.target.value)}
                      placeholder="Threads durchsuchen…"
                      className="w-full bg-[#1e1d1b] border border-white/[0.08] focus:border-[#d97757]/50 focus:outline-none rounded-lg pl-8 pr-7 py-1.5 text-[12.5px] text-[#eceae4] placeholder:text-[#6e6a63] transition-colors"
                    />
                    {threadSearch && (
                      <button
                        type="button"
                        onClick={() => setThreadSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#76726a] hover:text-[#eceae4] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Status Filter Chips */}
                  <div className="flex items-center gap-1 flex-wrap">
                    {(
                      [
                        { key: 'all', label: 'Alle', count: counts.total },
                        { key: 'active', label: 'Aktiv', count: counts.active },
                        { key: 'waiting', label: 'Wartet', count: counts.waiting },
                        { key: 'idle', label: 'Inaktiv', count: counts.idle },
                        { key: 'resolved', label: 'Gelöst', count: counts.resolved },
                      ] as const
                    ).map((chip) => {
                      const active = threadFilter === chip.key;
                      if (chip.key !== 'all' && chip.count === 0 && !active) return null;
                      return (
                        <button
                          key={chip.key}
                          type="button"
                          onClick={() => setThreadFilter(chip.key)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#2a2925] border-[#d97757]/45 text-[#f4f2ec]'
                              : 'bg-transparent border-white/[0.07] text-[#8f8b83] hover:text-[#dcd9d0] hover:bg-white/[0.03]'
                          }`}
                        >
                          <span>{chip.label}</span>
                          <span className="font-mono text-[10px] opacity-75">{chip.count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Collapsible Status Groups */}
                <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
                  {visibleSections.length === 0 ? (
                    <div className="py-10 text-center text-[12px] text-[#76726a]">
                      Keine passenden Threads gefunden.
                    </div>
                  ) : (
                    visibleSections.map((section) => {
                      const items = groupedThreads[section.key];
                      const forceExpand =
                        threadSearch.trim().length > 0 || threadFilter === section.key;
                      const isCollapsed = !forceExpand && collapsedGroups[section.key];

                      return (
                        <div key={section.key} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => toggleGroupCollapsed(section.key)}
                            className="w-full flex items-center justify-between px-1.5 py-1 rounded-md hover:bg-white/[0.03] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isCollapsed ? (
                                <ChevronRight className="w-3.5 h-3.5 text-[#7c7870] shrink-0" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-[#7c7870] shrink-0" />
                              )}
                              <span
                                className={`text-[11.5px] font-semibold tracking-wide ${section.accentClass}`}
                              >
                                {section.label}
                              </span>
                              <span className="text-[11px] text-[#76726a] font-mono">
                                · {items.length}
                              </span>
                            </div>
                            <span className="text-[10.5px] text-[#6d6962]">{section.subtitle}</span>
                          </button>

                          {!isCollapsed && (
                            <div className="space-y-1">
                              {items.map((thread) => {
                                const isResolved =
                                  thread.status === 'completed' || thread.status === 'archived';
                                const isRunning =
                                  thread.status === 'running' || thread.status === 'queued';
                                const busy = updatingStatusId === thread.id;
                                const summaryText =
                                  thread.statusSummary ||
                                  (thread.lastError
                                    ? thread.lastError
                                    : thread.branchName
                                      ? `Branch: ${thread.branchName}`
                                      : THREAD_STATUS_META[thread.status].label);

                                return (
                                  <div
                                    key={thread.id}
                                    onClick={() => onSelectThread(thread.id)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onSelectThread(thread.id);
                                      }
                                    }}
                                    className={`group rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                                      thread.status === 'waiting_for_user'
                                        ? 'bg-[#1c1a16] hover:bg-[#23201a] border-[#e0a853]/20 hover:border-[#e0a853]/40'
                                        : thread.status === 'failed'
                                          ? 'bg-[#1e1817] hover:bg-[#251d1c] border-[#d9655b]/25 hover:border-[#d9655b]/45'
                                          : isRunning
                                            ? 'bg-[#1d1a17] hover:bg-[#24201c] border-[#d97757]/25 hover:border-[#d97757]/45'
                                            : isResolved
                                              ? 'bg-[#181816] hover:bg-[#1f1e1c] border-white/[0.05] opacity-80 hover:opacity-100'
                                              : 'bg-[#1a1917] hover:bg-[#22211e] border-white/[0.07]'
                                    }`}
                                  >
                                    <div className="flex items-start gap-2.5">
                                      <div className="mt-0.5">
                                        {renderStatusIcon(thread.status)}
                                      </div>

                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                          <span
                                            className={`text-[13px] font-medium truncate ${
                                              isResolved ? 'text-[#a8a49b]' : 'text-[#f2f0ea]'
                                            }`}
                                          >
                                            {thread.title}
                                          </span>

                                          <div className="flex items-center gap-1.5 shrink-0">
                                            {!isRunning && (
                                              <button
                                                type="button"
                                                disabled={busy}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  void handleUpdateThreadStatus(
                                                    thread.id,
                                                    isResolved ? 'idle' : 'completed',
                                                  );
                                                }}
                                                title={
                                                  isResolved
                                                    ? 'Thread wieder öffnen (Inaktiv)'
                                                    : 'Als gelöst markieren'
                                                }
                                                className={`p-1 rounded-md border transition-all cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100 ${
                                                  isResolved
                                                    ? 'border-white/[0.1] bg-[#242320] text-[#b5b1a8] hover:text-[#f2f0ea]'
                                                    : 'border-[#5ea87d]/30 bg-[#5ea87d]/12 text-[#74bc91] hover:bg-[#5ea87d]/25'
                                                }`}
                                              >
                                                {isResolved ? (
                                                  <RotateCcw className="w-3 h-3" />
                                                ) : (
                                                  <Check className="w-3 h-3" />
                                                )}
                                              </button>
                                            )}
                                            <span className="text-[11px] text-[#7c7870] font-mono">
                                              {formatShortRelativeTime(thread.updatedAt)}
                                            </span>
                                          </div>
                                        </div>

                                        <p className="mt-0.5 text-[11.5px] text-[#8f8b83] truncate">
                                          {summaryText}
                                        </p>

                                        {(thread.branchName || thread.totalCostUsd > 0) && (
                                          <div className="mt-1.5 flex items-center gap-2 text-[10.5px] text-[#76726a]">
                                            {thread.branchName && (
                                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-[#5ea87d]/10 text-[#7cc89c] font-mono truncate max-w-[180px]">
                                                <GitBranch className="w-2.5 h-2.5 shrink-0" />
                                                <span className="truncate">{thread.branchName}</span>
                                              </span>
                                            )}
                                            {thread.totalCostUsd > 0 && (
                                              <span className="font-mono text-[#8a867e]">
                                                {formatUsd(thread.totalCostUsd)}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )
          ) : (
            /* LEVEL 2: THREAD DETAIL INSPECTOR */
            <>
              {/* Thread Sub-Header */}
              <div className="px-4 py-2.5 border-b border-white/[0.07] bg-[#191816] shrink-0 space-y-2">
                {/* Back button + Status Action Bar */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onSelectThread(null)}
                    className="inline-flex items-center gap-1.5 px-2 py-1 -ml-2 rounded-md text-[12px] text-[#a8a49b] hover:text-[#f2f0ea] hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Alle Threads</span>
                    {counts.total > 1 && (
                      <span className="text-[10.5px] font-mono text-[#76726a]">
                        ({counts.total})
                      </span>
                    )}
                  </button>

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
                      <>
                        <select
                          aria-label="Thread-Status ändern"
                          value={selectedThread.status}
                          disabled={updatingStatusId === selectedThread.id}
                          onChange={(e) =>
                            void handleUpdateThreadStatus(
                              selectedThread.id,
                              e.target.value as ThreadStatus,
                            )
                          }
                          className="bg-[#23221f] border border-white/[0.09] rounded-md px-2 py-1 text-[11px] text-[#d8d5ce] focus:outline-none focus:border-[#d97757]/50 cursor-pointer"
                        >
                          <option value="waiting_for_user">Wartet auf dich</option>
                          <option value="idle">Inaktiv</option>
                          <option value="completed">Gelöst</option>
                          <option value="archived">Archiviert</option>
                          {selectedThread.status === 'failed' && (
                            <option value="failed">Fehler</option>
                          )}
                        </select>

                        {selectedThread.status === 'completed' ||
                        selectedThread.status === 'archived' ? (
                          <button
                            type="button"
                            disabled={updatingStatusId === selectedThread.id}
                            onClick={() => void handleUpdateThreadStatus(selectedThread.id, 'idle')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#262522] hover:bg-[#31302c] border border-white/[0.08] text-[#dcd9d0] text-[11.5px] font-medium transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Wieder öffnen
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={updatingStatusId === selectedThread.id}
                            onClick={() =>
                              void handleUpdateThreadStatus(selectedThread.id, 'completed')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#5ea87d]/18 hover:bg-[#5ea87d]/28 border border-[#5ea87d]/35 text-[#86d2a5] text-[11.5px] font-medium transition-colors cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Gelöst
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleDeleteThread()}
                          title="Thread & ggf. Worktree löschen"
                          className="p-1.5 rounded-md text-[#7c7870] hover:text-[#e37d74] hover:bg-[#d9655b]/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Title & Status Badge */}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {renderStatusIcon(selectedThread.status)}
                    <h3 className="text-[14px] font-semibold text-[#f4f2ec] truncate flex-1">
                      {selectedThread.title}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border shrink-0 ${
                        THREAD_STATUS_META[selectedThread.status].badgeClass
                      }`}
                    >
                      {THREAD_STATUS_META[selectedThread.status].label}
                    </span>
                  </div>

                  {selectedThread.status === 'waiting_for_user' && selectedThread.statusSummary && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-[#e0a853]/12 border border-[#e0a853]/28 text-[11.5px] text-[#f3ca82] flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#e0a853]" />
                      <span className="leading-snug">{selectedThread.statusSummary}</span>
                    </div>
                  )}

                  {selectedThread.status === 'running' && selectedThread.statusSummary && (
                    <div className="mt-1.5 text-[11.5px] text-[#e68a6b] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d97757] animate-pulse shrink-0" />
                      <span className="truncate">{selectedThread.statusSummary}</span>
                    </div>
                  )}

                  <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-[#7c7870]">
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
                {groupedBlocks.map((block, idx) => {
                  if (block.kind === 'activity') {
                    const isLast = idx === groupedBlocks.length - 1;
                    return (
                      <ActivityGroup
                        key={block.id}
                        items={block.items}
                        isActiveGroup={selectedThread.status === 'running' && isLast}
                      />
                    );
                  }

                  const { event } = block;

                  if (event.type === 'user_message') {
                    const msgAttachments = extractAttachmentsFromMetadata(event.metadata);
                    return (
                      <div key={event.id} className="flex justify-end">
                        <div className="max-w-[90%] rounded-2xl rounded-tr-sm bg-[#2d201a] border border-[#d97757]/30 border-r-[3px] border-r-[#d97757] px-3.5 py-2.5 shadow-sm">
                          <div className="flex items-center justify-between gap-3 text-[10.5px] mb-1">
                            <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-[#f0a084]">
                              <User className="w-3 h-3" />
                              Du
                            </span>
                            <span className="text-[#c99b88] text-[10px]">
                              {event.title ?? 'Nachricht'}
                            </span>
                          </div>
                          <div className="text-[13px] text-[#faf7f2] whitespace-pre-wrap break-words leading-relaxed">
                            {event.content}
                          </div>
                          <MessageAttachments attachments={msgAttachments} />
                        </div>
                      </div>
                    );
                  }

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

                  return null;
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
                    <MarkdownContent content={streamingText} compact />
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

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setSteerDragOver(true);
                  }}
                  onDragLeave={() => setSteerDragOver(false)}
                  onDrop={handleSteerDrop}
                  className={`rounded-xl bg-[#141413] border transition-colors ${
                    steerDragOver
                      ? 'border-[#d97757] bg-[#1f1a16]'
                      : 'border-white/[0.1] focus-within:border-[#d97757]/55'
                  }`}
                >
                  <ComposerAttachments
                    attachments={steerAttachments}
                    onRemove={(id) =>
                      setSteerAttachments((prev) => prev.filter((a) => a.id !== id))
                    }
                  />

                  <textarea
                    id="input-steer-thread"
                    rows={2}
                    value={steerPrompt}
                    onChange={(e) => setSteerPrompt(e.target.value)}
                    onKeyDown={handleSteerKeyDown}
                    onPaste={handleSteerPaste}
                    disabled={selectedThread.status === 'running'}
                    placeholder={
                      selectedThread.status === 'running'
                        ? 'Thread läuft… (Stopp zum Abbrechen)'
                        : 'Thread steuern oder Screenshot einfügen (Strg+V / Drag & Drop)…'
                    }
                    className="w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-[12.5px] text-[#f2f0ea] placeholder:text-[#6d6962] focus:outline-none disabled:opacity-50"
                  />

                  <input
                    ref={steerFileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = '';
                      if (files.length > 0) void handleSteerAttachFiles(files);
                    }}
                  />

                  <div className="px-2.5 pb-2 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={selectedThread.status === 'running' || steerUploading}
                        onClick={() => steerFileInputRef.current?.click()}
                        title="Screenshot oder Datei anhängen (oder per Strg+V / Drag & Drop)"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1d1c1a] hover:bg-[#262522] border border-white/[0.08] text-[11px] text-[#b5b1a8] hover:text-[#f2f0ea] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {steerUploading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d97757]" />
                        ) : (
                          <Paperclip className="w-3.5 h-3.5" />
                        )}
                      </button>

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
                        steering ||
                        steerUploading ||
                        selectedThread.status === 'running' ||
                        (!steerPrompt.trim() && steerAttachments.length === 0)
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
              {/* Targets List (Top of tab so all repos are immediately visible) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[#7c7870]">
                    Verknüpfte Ordner, Repos & Infra-Ziele ({project.targets.length})
                  </h3>
                  {addingTarget && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#e68a6b]">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Verknüpfe…
                    </span>
                  )}
                </div>

                {targetFeedback && (
                  <div className="p-2.5 rounded-lg bg-[#5ea87d]/12 border border-[#5ea87d]/30 text-[11.5px] text-[#7cc89c] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{targetFeedback}</span>
                  </div>
                )}

                {project.targets.length === 0 ? (
                  <p className="text-[12.5px] text-[#8a867e] p-3.5 rounded-lg bg-[#1c1b19] border border-white/[0.07]">
                    Noch keine Ziele verknüpft. Wähle unten einen lokalen Ordner oder ein
                    GitHub-Repo aus – es wird sofort hinzugefügt.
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
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-[#eceae4]">
                    Weiteres Repo / Ziel hinzufügen
                  </span>
                  <span className="text-[10.5px] text-[#7c7870]">
                    Ordner/GitHub wird sofort verknüpft
                  </span>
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
                    placeholder="Bezeichnung (optional)"
                    className="bg-[#141413] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-[12px] text-[#eceae4] placeholder:text-[#66625b]"
                  />
                </div>

                {targetKind !== 'infra_context' && (
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePickNativeTarget()}
                      disabled={pickingNativeTarget || addingTarget}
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
                      disabled={addingTarget}
                      onClick={() => setTargetBrowserOpen(true)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[11.5px] text-[#eceae4] cursor-pointer disabled:opacity-50"
                    >
                      <FolderSearch className="w-3 h-3 text-[#a8a49b]" />
                      Browser
                    </button>
                    <button
                      type="button"
                      disabled={addingTarget}
                      onClick={() => setTargetGithubOpen(true)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[11.5px] text-[#f2f0ea] cursor-pointer disabled:opacity-50"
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
                      : 'Oder Pfad manuell einfügen & unten hinzufügen'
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
                  {addingTarget ? 'Verknüpfe…' : 'Manuellen Pfad hinzufügen'}
                </button>
              </form>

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
            void addTargetDirectly({ path: picked, kind: 'local_folder' });
          }}
          onClose={() => setTargetBrowserOpen(false)}
        />
      )}

      {targetGithubOpen && (
        <GitHubRepoModal
          onSelected={({ localPath, repoName, repoSlug }) => {
            void addTargetDirectly({
              path: localPath,
              label: repoName,
              kind: 'git_repo',
              repoSlug,
            });
          }}
          onClose={() => setTargetGithubOpen(false)}
        />
      )}
    </section>
  );
}
