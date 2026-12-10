import { useMemo, useState } from 'react';
import {
  Folder,
  FolderGit2,
  KeyRound,
  Pin,
  Plus,
  Search,
  Settings,
  Terminal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { ProjectDto, SettingsStatusDto, UsageSummaryDto } from '@forgedesk/shared';
import type { WsConnectionState } from '../api/ws';
import { formatTokens, formatUsd } from './format';

interface SidebarProps {
  projects: ProjectDto[];
  selectedProjectId: string | null;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onOpenSettings: () => void;
  usage: UsageSummaryDto | null;
  settings: SettingsStatusDto | null;
  wsState: WsConnectionState;
}

export function Sidebar({
  projects,
  selectedProjectId,
  onSelectProject,
  onCreateProject,
  onOpenSettings,
  usage,
  settings,
  wsState,
}: SidebarProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.targets.some((t) => t.label.toLowerCase().includes(q) || t.path.toLowerCase().includes(q)),
    );
  }, [projects, search]);

  const pinnedProjects = filtered.filter((p) => p.pinned);
  const regularProjects = filtered.filter((p) => !p.pinned);

  const percentUsed = usage?.monthlyPercentUsed ?? 0;
  const barTone =
    percentUsed >= 85 ? 'bg-[#d9655b]' : percentUsed >= 60 ? 'bg-[#d8a24a]' : 'bg-[#d97757]';

  const renderProjectRow = (project: ProjectDto) => {
    const selected = project.id === selectedProjectId;
    const hasGit = project.targets.some((t) => t.kind === 'git_repo');
    const isRunning = project.stats.runningThreads > 0;

    return (
      <button
        key={project.id}
        type="button"
        onClick={() => onSelectProject(project.id)}
        className={`group w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-start gap-2.5 cursor-pointer ${
          selected
            ? 'bg-[#282724] text-[#f5f3ee]'
            : 'text-[#b5b1a8] hover:bg-[#201f1d] hover:text-[#eceae4]'
        }`}
      >
        <div
          className={`mt-0.5 shrink-0 ${
            selected ? 'text-[#d97757]' : 'text-[#7d7970] group-hover:text-[#a8a49b]'
          }`}
        >
          {hasGit ? <FolderGit2 className="w-4 h-4" /> : <Folder className="w-4 h-4" />}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-[13px] font-medium leading-tight">{project.name}</span>
            {project.pinned && <Pin className="w-3 h-3 text-[#76726a] shrink-0" />}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-[#7c7870]">
            {isRunning ? (
              <span className="inline-flex items-center gap-1 text-[#e68a6b] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-[#d97757] animate-pulse" />
                {project.stats.runningThreads} aktiv
              </span>
            ) : (
              <span>
                {project.stats.totalThreads}{' '}
                {project.stats.totalThreads === 1 ? 'Thread' : 'Threads'}
              </span>
            )}
            <span>·</span>
            <span>
              {project.targets.length} {project.targets.length === 1 ? 'Ziel' : 'Ziele'}
            </span>
            {project.stats.totalCostUsd > 0 && (
              <>
                <span>·</span>
                <span className="font-mono text-[#9d988f]">
                  {formatUsd(project.stats.totalCostUsd)}
                </span>
              </>
            )}
          </div>
        </div>
      </button>
    );
  };

  return (
    <aside className="w-[276px] shrink-0 h-full bg-[#181816] border-r border-white/[0.08] flex flex-col select-none">
      {/* Header */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[#d97757]/16 border border-[#d97757]/30 flex items-center justify-center text-[#d97757]">
            <Terminal className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-[14px] font-semibold tracking-tight text-[#f2f0ea] leading-none">
              ForgeDesk
            </h1>
            <p className="text-[10.5px] text-[#7c7870] mt-0.5">Lokaler Orchestrator</p>
          </div>
        </div>

        <span
          title={
            wsState === 'connected'
              ? 'Live-Verbindung zum lokalen Daemon aktiv'
              : 'Verbindung zum Daemon wird hergestellt...'
          }
          className={`inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-md ${
            wsState === 'connected'
              ? 'text-[#6bb88b] bg-[#5ea87d]/10'
              : 'text-[#e0a853] bg-[#d8a24a]/10'
          }`}
        >
          {wsState === 'connected' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
          {wsState === 'connected' ? 'Live' : 'Sync'}
        </span>
      </div>

      {/* Primary Action + Search */}
      <div className="px-3 pb-3 space-y-2">
        <button
          id="btn-new-project"
          type="button"
          onClick={onCreateProject}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#d97757] hover:bg-[#e48667] text-[#141413] text-[13px] font-semibold transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.4]" />
          Neues Projekt
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#76726a] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Projekte durchsuchen…"
            className="w-full bg-[#1f1e1c] border border-white/[0.08] focus:border-[#d97757]/50 focus:outline-none rounded-lg pl-8 pr-3 py-1.5 text-[12.5px] text-[#eceae4] placeholder:text-[#6e6a63] transition-colors"
          />
        </div>
      </div>

      {/* Project Lists */}
      <nav className="flex-1 overflow-y-auto px-2.5 space-y-4 pb-4">
        {projects.length === 0 ? (
          <div className="mx-1 mt-4 p-3.5 rounded-lg bg-[#1e1d1b] border border-white/[0.06] text-center">
            <p className="text-[12.5px] text-[#a8a49b] font-medium">Noch keine Projekte</p>
            <p className="text-[11.5px] text-[#76726a] mt-1 leading-relaxed">
              Lege dein erstes Projekt an und verknüpfe einen lokalen Ordner oder ein Git-Repo.
            </p>
          </div>
        ) : (
          <>
            {pinnedProjects.length > 0 && (
              <div>
                <div className="px-2.5 mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#726e66]">
                  Angepinnt
                </div>
                <div className="space-y-0.5">{pinnedProjects.map(renderProjectRow)}</div>
              </div>
            )}

            <div>
              <div className="px-2.5 mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#726e66]">
                {pinnedProjects.length > 0 ? 'Weitere Projekte' : 'Projekte'}
              </div>
              {regularProjects.length > 0 ? (
                <div className="space-y-0.5">{regularProjects.map(renderProjectRow)}</div>
              ) : (
                <p className="px-2.5 text-[11.5px] text-[#6d6962]">Keine Treffer</p>
              )}
            </div>
          </>
        )}
      </nav>

      {/* Bottom Monthly Budget & Settings */}
      <div className="p-3 border-t border-white/[0.08] bg-[#151513] space-y-2.5">
        <div className="p-2.5 rounded-lg bg-[#1d1c1a] border border-white/[0.07]">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-medium text-[#d8d5ce]">Anthropic API</span>
            <span className="font-mono text-[#a8a49b]">{percentUsed.toFixed(1)} %</span>
          </div>

          <div className="mt-1.5 flex items-baseline justify-between font-mono">
            <span className="text-[13px] font-semibold text-[#f2f0ea]">
              {formatUsd(usage?.monthlySpentUsd ?? 0)}
            </span>
            <span className="text-[11px] text-[#7c7870]">
              / {formatUsd(usage?.monthlyBudgetUsd ?? 200)} ({usage?.monthKey ?? 'Monat'})
            </span>
          </div>

          <div className="mt-2 h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${barTone}`}
              style={{ width: `${Math.min(100, Math.max(percentUsed, percentUsed > 0 ? 2 : 0))}%` }}
            />
          </div>

          <div className="mt-2 flex items-center justify-between text-[10.5px] text-[#7c7870]">
            <span>
              In {formatTokens(usage?.monthlyInputTokens ?? 0)} · Out{' '}
              {formatTokens(usage?.monthlyOutputTokens ?? 0)}
            </span>
            <span>Cache {usage?.cacheHitRate ?? 0}%</span>
          </div>
        </div>

        <button
          id="btn-open-settings"
          type="button"
          onClick={onOpenSettings}
          className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg bg-[#1d1c1a] hover:bg-[#262522] border border-white/[0.07] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound
              className={`w-3.5 h-3.5 shrink-0 ${
                settings?.anthropicKeyConfigured ? 'text-[#5ea87d]' : 'text-[#e0a853]'
              }`}
            />
            <span className="text-[12px] truncate text-[#d8d5ce]">
              {settings?.anthropicKeyConfigured
                ? `Key aktiv (${settings.anthropicKeySource === 'env' ? 'ENV' : 'Lokal'})`
                : 'API-Key einrichten'}
            </span>
          </div>
          <Settings className="w-3.5 h-3.5 text-[#8a867e] shrink-0" />
        </button>
      </div>
    </aside>
  );
}
