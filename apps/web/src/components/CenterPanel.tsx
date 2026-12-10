import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  Cpu,
  Edit3,
  Folder,
  FolderGit2,
  MessageSquarePlus,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Server,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ModelDefinition, ProjectDto, SettingsStatusDto, ThreadDto } from '@forgedesk/shared';
import { api } from '../api/client';
import {
  formatRelativeTime,
  formatTokens,
  formatUsd,
  PERMISSION_PROFILE_META,
  THREAD_STATUS_META,
} from './format';

interface CenterPanelProps {
  project: ProjectDto | null;
  threads: ThreadDto[];
  selectedThreadId: string | null;
  models: ModelDefinition[];
  settings: SettingsStatusDto | null;
  onSelectThread: (threadId: string) => void;
  onThreadCreated: (thread: ThreadDto) => void;
  onEditProject: () => void;
  onTogglePin: () => void;
  onDeleteProject: () => void;
  onOpenContextTab: () => void;
  onOpenSettings: () => void;
  onCreateProject: () => void;
}

export function CenterPanel({
  project,
  threads,
  selectedThreadId,
  models,
  settings,
  onSelectThread,
  onThreadCreated,
  onEditProject,
  onTogglePin,
  onDeleteProject,
  onOpenContextTab,
  onOpenSettings,
  onCreateProject,
}: CenterPanelProps) {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!project) return;
    const defaultTarget =
      project.targets.find((t) => t.isDefault && (t.kind === 'local_folder' || t.kind === 'git_repo')) ??
      project.targets.find((t) => t.kind === 'local_folder' || t.kind === 'git_repo');
    setSelectedTargetId(defaultTarget?.id ?? '');
    setSelectedModel(project.defaultModel);
    setError(null);
  }, [project?.id, project?.defaultModel, project?.targets.length]);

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
            Dein lokaler Multi-Agent-Workspace mit direktem Zugriff auf lokale Ordner, Git-Repos und
            dein Anthropic-API-Guthaben.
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

  const folderTargets = project.targets.filter(
    (t) => t.kind === 'local_folder' || t.kind === 'git_repo',
  );
  const permMeta = PERMISSION_PROFILE_META[project.permissionProfile];

  const handleStartThread = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim()) return;

    const derivedTitle =
      title.trim() ||
      prompt
        .trim()
        .split('\n')[0]!
        .slice(0, 72)
        .trim();

    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createThread(project.id, {
        title: derivedTitle,
        prompt: prompt.trim(),
        targetId: selectedTargetId || null,
        workspaceMode: 'direct_folder',
        engine: 'claude',
        model: selectedModel || project.defaultModel,
      });
      setTitle('');
      setPrompt('');
      onThreadCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Thread konnte nicht gestartet werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleStartThread();
    }
  };

  return (
    <main className="flex-1 min-w-[360px] h-full bg-[#141413] border-r border-white/[0.08] flex flex-col overflow-hidden">
      {/* Project Header */}
      <header className="px-5 py-4 border-b border-white/[0.08] bg-[#161614] shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[17px] font-semibold tracking-tight text-[#f4f2ec] truncate">
                {project.name}
              </h2>
              <span
                title={permMeta.description}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono ${permMeta.tone}`}
              >
                <Shield className="w-3 h-3" />
                {permMeta.shortLabel}
              </span>
            </div>
            {project.description && (
              <p className="text-[12.5px] text-[#8f8b83] mt-1">{project.description}</p>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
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
        <div className="mt-3 flex items-center gap-1.5 flex-wrap">
          {project.targets.map((target) => (
            <button
              key={target.id}
              type="button"
              onClick={onOpenContextTab}
              title={target.path}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] border transition-colors cursor-pointer ${
                target.exists === false
                  ? 'bg-[#d9655b]/10 border-[#d9655b]/30 text-[#e88c84]'
                  : 'bg-[#1f1e1c] hover:bg-[#272623] border-white/[0.08] text-[#cfcbb8]'
              }`}
            >
              {target.kind === 'git_repo' ? (
                <FolderGit2 className="w-3.5 h-3.5 text-[#d97757]" />
              ) : target.kind === 'infra_context' ? (
                <Server className="w-3.5 h-3.5 text-[#8db3d9]" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-[#a8a49b]" />
              )}
              <span className="max-w-[180px] truncate">{target.label}</span>
              {target.repoSlug && (
                <span className="text-[10.5px] font-mono text-[#7c7870]">{target.repoSlug}</span>
              )}
            </button>
          ))}
          <button
            type="button"
            onClick={onOpenContextTab}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] border border-dashed border-white/[0.14] text-[#9b978e] hover:text-[#eceae4] hover:border-white/[0.28] transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Ordner / Ziel verknüpfen
          </button>
        </div>
      </header>

      {/* Missing API Key Banner */}
      {settings && !settings.anthropicKeyConfigured && (
        <div className="mx-5 mt-4 p-3 rounded-lg bg-[#d8a24a]/10 border border-[#d8a24a]/25 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[12.5px] text-[#e6ba6c]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Kein <code className="font-mono">ANTHROPIC_API_KEY</code> aktiv. Hinterlege deinen Key,
              um Claude-Threads auszuführen.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-3 py-1 rounded-md bg-[#d8a24a]/20 hover:bg-[#d8a24a]/30 text-[#f4d498] text-[12px] font-medium shrink-0 cursor-pointer"
          >
            Key hinterlegen
          </button>
        </div>
      )}

      {/* Main Content: Thread List + Phase 1 Launcher */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {/* Thread list */}
        <section>
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[#7c7870]">
              Aktive & letzte Threads ({threads.length})
            </h3>
            <span className="text-[11px] text-[#6d6962]">
              Koordinator-MCP & Decision-Cards folgen in Phase 2
            </span>
          </div>

          {threads.length === 0 ? (
            <div className="p-5 rounded-xl bg-[#1a1917] border border-white/[0.07] text-center space-y-1.5">
              <MessageSquarePlus className="w-5 h-5 mx-auto text-[#7c7870]" />
              <p className="text-[13px] font-medium text-[#cfcbb8]">Noch keine Threads in diesem Projekt</p>
              <p className="text-[12px] text-[#7c7870]">
                Starte unten deine erste Aufgabe mit Claude Agent SDK direkt auf deinem lokalen
                Ordner.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {threads.map((thread) => {
                const statusMeta = THREAD_STATUS_META[thread.status];
                const isSelected = thread.id === selectedThreadId;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#21201d] border-[#d97757]/45'
                        : 'bg-[#1a1917] hover:bg-[#1f1e1c] border-white/[0.07]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dotClass}`} />
                          <span className="text-[13.5px] font-medium text-[#f2f0ea] truncate">
                            {thread.title}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11.5px] text-[#837f77]">
                          <span className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium ${statusMeta.badgeClass}`}>
                            {statusMeta.label}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                            <Cpu className="w-3 h-3" />
                            {thread.model}
                          </span>
                          {thread.externalSessionId && (
                            <span
                              title={`Resume-Session aktiv: ${thread.externalSessionId}`}
                              className="inline-flex items-center gap-1 text-[#6bb88b]"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Resume bereit
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 space-y-1">
                        <div className="text-[12px] font-mono font-medium text-[#d8d5ce]">
                          {formatUsd(thread.totalCostUsd)}
                        </div>
                        <div className="text-[11px] text-[#76726a]">
                          {formatRelativeTime(thread.updatedAt)}
                        </div>
                      </div>
                    </div>

                    {thread.workingDirectory && (
                      <div className="mt-2 pt-2 border-t border-white/[0.05] flex items-center justify-between gap-2 text-[11px] text-[#76726a]">
                        <span className="font-mono truncate">{thread.workingDirectory}</span>
                        {(thread.totalInputTokens > 0 || thread.totalOutputTokens > 0) && (
                          <span className="font-mono shrink-0">
                            {formatTokens(thread.totalInputTokens)} in /{' '}
                            {formatTokens(thread.totalOutputTokens)} out
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Sticky Task Composer (Start New Thread) */}
      <form
        onSubmit={handleStartThread}
        className="p-4 border-t border-white/[0.08] bg-[#171715] space-y-2.5 shrink-0"
      >
        {error && (
          <div className="p-2.5 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12px] text-[#e88c84]">
            {error}
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Thread-Titel (optional, wird sonst aus dem Prompt abgeleitet)"
            className="flex-1 min-w-[200px] bg-[#1f1e1c] border border-white/[0.08] focus:border-[#d97757]/50 focus:outline-none rounded-lg px-3 py-1.5 text-[12.5px] text-[#eceae4] placeholder:text-[#6d6962]"
          />

          {folderTargets.length > 0 && (
            <select
              value={selectedTargetId}
              onChange={(e) => setSelectedTargetId(e.target.value)}
              title="Arbeitsverzeichnis für diesen Thread"
              className="bg-[#1f1e1c] border border-white/[0.08] focus:border-[#d97757]/50 focus:outline-none rounded-lg px-2.5 py-1.5 text-[12px] text-[#d8d5ce] max-w-[180px]"
            >
              {folderTargets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="relative rounded-xl bg-[#1f1e1c] border border-white/[0.1] focus-within:border-[#d97757]/55 transition-colors">
          <textarea
            id="input-new-thread-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Aufgabe oder Frage für einen neuen Claude-Thread starten… (Strg+Enter)"
            className="w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-[13px] text-[#f2f0ea] placeholder:text-[#6f6b64] focus:outline-none"
          />

          <div className="px-3 pb-2.5 flex items-center justify-between gap-2">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="bg-[#161614] border border-white/[0.08] rounded-md px-2 py-1 text-[11.5px] text-[#cfcbb8] focus:outline-none focus:border-[#d97757]/50"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              id="btn-start-thread"
              type="submit"
              disabled={submitting || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-40 text-[#141413] text-[12.5px] font-semibold transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {submitting ? 'Starte…' : 'Thread starten'}
            </button>
          </div>
        </div>
      </form>
    </main>
  );
}
