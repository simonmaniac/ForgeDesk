import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  User,
  X,
} from 'lucide-react';
import { api, type GitHubRepo, type GitHubStatus } from '../api/client';
import { FolderPickerModal } from './FolderPickerModal';

const STORAGE_BASE_DIR_KEY = 'forgedesk_github_clone_base_dir';

interface GitHubRepoModalProps {
  onSelected: (result: { localPath: string; repoSlug: string; repoName: string }) => void;
  onClose: () => void;
}

export function GitHubRepoModal({ onSelected, onClose }: GitHubRepoModalProps) {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedOwner, setSelectedOwner] = useState<string>('all');
  const [selectedRepo, setSelectedRepo] = useState<GitHubRepo | null>(null);
  const [baseDir, setBaseDir] = useState<string>(
    () => window.localStorage.getItem(STORAGE_BASE_DIR_KEY) || '',
  );
  const [cloning, setCloning] = useState(false);
  const [pickingBaseDir, setPickingBaseDir] = useState(false);
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGitHub = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ghStatus, browseDefault] = await Promise.all([
        api.getGitHubStatus(),
        baseDir ? Promise.resolve(null) : api.browseDirectory(),
      ]);
      setStatus(ghStatus);

      if (!baseDir && browseDefault) {
        const preferred =
          browseDefault.quickPaths.find((p) =>
            p.path.toLowerCase().includes('entwicklung') || p.path.toLowerCase().includes('projekt'),
          )?.path ?? browseDefault.currentPath;
        setBaseDir(preferred);
      }

      if (ghStatus.authenticated) {
        const { repos: loaded } = await api.listGitHubRepos();
        setRepos(loaded);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub konnte nicht abgefragt werden.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGitHub();
  }, []);

  const owners = useMemo(() => {
    const map = new Map<string, { login: string; type: 'User' | 'Organization'; count: number }>();
    for (const r of repos) {
      const owner = r.owner || r.nameWithOwner.split('/')[0] || '';
      if (!owner) continue;
      const existing = map.get(owner);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(owner, { login: owner, type: r.ownerType, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [repos]);

  const filteredRepos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return repos.filter((r) => {
      if (selectedOwner !== 'all' && r.owner !== selectedOwner) return false;
      if (!q) return true;
      return (
        r.nameWithOwner.toLowerCase().includes(q) ||
        r.owner.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [repos, search, selectedOwner]);

  const handlePickBaseDir = async () => {
    setPickingBaseDir(true);
    try {
      const res = await api.pickFolderNative(baseDir || undefined);
      if (res.path) {
        setBaseDir(res.path);
        window.localStorage.setItem(STORAGE_BASE_DIR_KEY, res.path);
      } else if (!res.supported) {
        setFolderBrowserOpen(true);
      }
    } catch {
      setFolderBrowserOpen(true);
    } finally {
      setPickingBaseDir(false);
    }
  };

  const handleCloneAndSelect = async () => {
    if (!selectedRepo) return;
    if (!baseDir.trim()) {
      setError('Bitte wähle einen lokalen Zielordner aus, in den geklont werden soll.');
      return;
    }

    setCloning(true);
    setError(null);
    try {
      window.localStorage.setItem(STORAGE_BASE_DIR_KEY, baseDir.trim());
      const res = await api.cloneGitHubRepo(selectedRepo.nameWithOwner, baseDir.trim());
      onSelected({
        localPath: res.targetPath,
        repoSlug: res.repoSlug,
        repoName: selectedRepo.name,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Klonen fehlgeschlagen.');
    } finally {
      setCloning(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
        <div className="w-full max-w-2xl rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
          {/* Header */}
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#d97757]/15 border border-[#d97757]/30 flex items-center justify-center text-[#d97757] shrink-0">
                <FolderGit2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[14.5px] font-semibold text-[#f2f0ea]">
                  GitHub-Repository verbinden
                </h3>
                <p className="text-[11.5px] text-[#8a867e] truncate">
                  {status?.authenticated
                    ? `Verbunden als @${status.username} über lokale GitHub CLI (gh)`
                    : 'Nutzt deine lokale GitHub CLI (gh) für direkten Zugriff auf deine Repos'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void loadGitHub()}
                disabled={loading}
                title="Neu laden"
                className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          {loading ? (
            <div className="h-64 flex items-center justify-center gap-2 text-[13px] text-[#9b978e]">
              <Loader2 className="w-4 h-4 animate-spin text-[#d97757]" />
              Prüfe GitHub-Verbindung & lade Repositories…
            </div>
          ) : !status?.authenticated ? (
            <div className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-[#d8a24a]/10 border border-[#d8a24a]/25 space-y-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-[#e6ba6c]">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {status?.ghInstalled
                    ? 'GitHub CLI ist noch nicht eingeloggt'
                    : 'GitHub CLI (gh) ist noch nicht installiert'}
                </div>
                <p className="text-[12.5px] text-[#cfcbb8] leading-relaxed">
                  ForgeDesk verbindet sich sicher über die offizielle lokale GitHub CLI – ganz ohne
                  dass du ein GitHub-Passwort oder Token abtippen musst.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#141413] border border-white/[0.08] space-y-2.5">
                <div className="text-[12px] font-medium text-[#eceae4]">
                  Einmalig in PowerShell ausführen:
                </div>
                <pre className="p-3 rounded-lg bg-[#0f0f0e] border border-white/[0.06] text-[12px] font-mono text-[#dcd9d0] overflow-x-auto">
                  {status?.ghInstalled
                    ? 'gh auth login'
                    : 'winget install GitHub.cli\n# PowerShell kurz neu öffnen, dann:\ngh auth login'}
                </pre>
                <p className="text-[11.5px] text-[#8a867e]">
                  Im Dialog einfach <strong>GitHub.com → HTTPS → Login with a web browser</strong>{' '}
                  wählen. Danach hier auf „Erneut prüfen“ klicken.
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg text-[12.5px] text-[#a8a49b] hover:text-[#eceae4] cursor-pointer"
                >
                  Schließen
                </button>
                <button
                  type="button"
                  onClick={() => void loadGitHub()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#d97757] hover:bg-[#e48667] text-[#141413] text-[12.5px] font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Erneut prüfen
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Search Bar + Owner/Org Filter */}
              <div className="px-4 py-3 border-b border-white/[0.08] bg-[#161614] space-y-2.5">
                <div className="flex items-center gap-3">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#7c7870] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="GitHub-Repositories & Organisationen durchsuchen…"
                      className="w-full bg-[#1f1e1c] border border-white/[0.09] focus:border-[#d97757]/55 focus:outline-none rounded-lg pl-8 pr-3 py-1.5 text-[12.5px] text-[#eceae4] placeholder:text-[#6d6962]"
                    />
                  </div>
                  <span className="text-[11.5px] text-[#7c7870] shrink-0">
                    {filteredRepos.length} Repos
                  </span>
                </div>

                {owners.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSelectedOwner('all')}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        selectedOwner === 'all'
                          ? 'bg-[#d97757]/20 text-[#f1a186] border border-[#d97757]/40'
                          : 'bg-[#22211e] hover:bg-[#2c2b27] text-[#a8a49b] border border-white/[0.06]'
                      }`}
                    >
                      Alle ({repos.length})
                    </button>
                    {owners.map((o) => (
                      <button
                        key={o.login}
                        type="button"
                        onClick={() => setSelectedOwner(o.login)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                          selectedOwner === o.login
                            ? 'bg-[#d97757]/20 text-[#f1a186] border border-[#d97757]/40'
                            : 'bg-[#22211e] hover:bg-[#2c2b27] text-[#a8a49b] border border-white/[0.06]'
                        }`}
                      >
                        {o.type === 'Organization' ? (
                          <Building2 className="w-3 h-3 text-[#8db3d9]" />
                        ) : (
                          <User className="w-3 h-3 text-[#9b978e]" />
                        )}
                        <span>{o.login}</span>
                        <span className="text-[#7c7870]">({o.count})</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {error && (
                <div className="mx-4 mt-3 p-2.5 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12px] font-mono text-[#e88c84] whitespace-pre-wrap break-words max-h-36 overflow-y-auto shrink-0">
                  {error}
                </div>
              )}

              {/* Repo List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-[240px]">
                {filteredRepos.length === 0 ? (
                  <div className="h-44 flex items-center justify-center text-[12.5px] text-[#7c7870]">
                    Keine passenden Repositories gefunden.
                  </div>
                ) : (
                  filteredRepos.map((repo) => {
                    const active = selectedRepo?.nameWithOwner === repo.nameWithOwner;
                    return (
                      <button
                        key={repo.nameWithOwner}
                        type="button"
                        onClick={() => setSelectedRepo(repo)}
                        className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#252320] border-[#d97757]/55'
                            : 'bg-[#171614] hover:bg-[#201f1c] border-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {repo.isPrivate ? (
                              <Lock className="w-3.5 h-3.5 text-[#e0a853] shrink-0" />
                            ) : (
                              <Globe className="w-3.5 h-3.5 text-[#6bb88b] shrink-0" />
                            )}
                            <span className="text-[13px] font-medium font-mono text-[#f2f0ea] truncate">
                              {repo.nameWithOwner}
                            </span>
                          </div>
                          {repo.defaultBranch && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#8a867e] shrink-0">
                              <GitBranch className="w-3 h-3" />
                              {repo.defaultBranch}
                            </span>
                          )}
                        </div>
                        {repo.description && (
                          <p className="mt-1 text-[12px] text-[#9b978e] line-clamp-1">
                            {repo.description}
                          </p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Base Clone Directory + Submit Footer */}
              <div className="p-4 border-t border-white/[0.08] bg-[#161614] space-y-3">
                <div>
                  <label className="block text-[11.5px] font-medium text-[#cfcbb8] mb-1">
                    Lokaler Ziel-Basisordner (Repo wird dort geklont oder wiederverwendet)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={baseDir}
                      onChange={(e) => setBaseDir(e.target.value)}
                      placeholder="z. B. C:\Entwicklung\Programme"
                      className="flex-1 bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-1.5 text-[12px] font-mono text-[#eceae4]"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickBaseDir()}
                      disabled={pickingBaseDir}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#262522] hover:bg-[#31302c] text-[12px] text-[#eceae4] cursor-pointer shrink-0"
                    >
                      {pickingBaseDir ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 text-[#d97757]" />
                      )}
                      Durchsuchen…
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11.5px] text-[#8a867e] truncate">
                    {selectedRepo ? (
                      <span className="inline-flex items-center gap-1.5 text-[#7cc89c]">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Ausgewählt: <span className="font-mono">{selectedRepo.nameWithOwner}</span>
                      </span>
                    ) : (
                      'Wähle oben ein Repository aus.'
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-3 py-1.5 rounded-lg text-[12px] text-[#a8a49b] hover:text-[#eceae4] cursor-pointer"
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      disabled={!selectedRepo || !baseDir.trim() || cloning}
                      onClick={() => void handleCloneAndSelect()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-40 text-[#141413] text-[12.5px] font-semibold cursor-pointer"
                    >
                      {cloning ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Klone…
                        </>
                      ) : (
                        <>
                          <FolderGit2 className="w-3.5 h-3.5" />
                          Verbinden & auswählen
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {folderBrowserOpen && (
        <FolderPickerModal
          initialPath={baseDir || undefined}
          title="Basisordner für GitHub-Klone wählen"
          onSelect={(picked) => {
            setBaseDir(picked);
            window.localStorage.setItem(STORAGE_BASE_DIR_KEY, picked);
          }}
          onClose={() => setFolderBrowserOpen(false)}
        />
      )}
    </>
  );
}
