import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderGit2,
  FolderOpen,
  FolderSearch,
  Github,
  Loader2,
  X,
} from 'lucide-react';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_EFFORT,
  PERMISSION_PROFILES,
  type EffortLevel,
  type ModelDefinition,
  type PermissionProfile,
  type ProjectDto,
} from '@forgedesk/shared';
import { api, type PathValidationResult } from '../api/client';
import { EffortSelector } from './EffortSelector';
import { FolderPickerModal } from './FolderPickerModal';
import { PERMISSION_PROFILE_META } from './format';
import { GitHubRepoModal } from './GitHubRepoModal';

interface ProjectModalProps {
  mode: 'create' | 'edit';
  initialProject?: ProjectDto | null;
  models: ModelDefinition[];
  defaultModel: string;
  defaultEffort?: EffortLevel;
  defaultPermissionProfile: PermissionProfile;
  onClose: () => void;
  onSaved: (project: ProjectDto) => void;
}

export function ProjectModal({
  mode,
  initialProject,
  models,
  defaultModel,
  defaultEffort = DEFAULT_EFFORT,
  defaultPermissionProfile,
  onClose,
  onSaved,
}: ProjectModalProps) {
  const [name, setName] = useState(initialProject?.name ?? '');
  const [description, setDescription] = useState(initialProject?.description ?? '');
  const [pinned, setPinned] = useState(initialProject?.pinned ?? false);
  const [model, setModel] = useState(
    initialProject?.defaultModel ?? defaultModel ?? DEFAULT_CLAUDE_MODEL,
  );
  const [effort, setEffort] = useState<EffortLevel>(
    initialProject?.defaultEffort ?? defaultEffort ?? DEFAULT_EFFORT,
  );
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>(
    initialProject?.permissionProfile ?? defaultPermissionProfile,
  );

  // Optional initial folder when creating a new project
  const [initialPath, setInitialPath] = useState('');
  const [pathCheck, setPathCheck] = useState<PathValidationResult | null>(null);
  const [pickingNative, setPickingNative] = useState(false);
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const [githubModalOpen, setGithubModalOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validateAndApplyPath = async (rawPath: string) => {
    const trimmed = rawPath.trim();
    setInitialPath(trimmed);
    if (!trimmed) {
      setPathCheck(null);
      return;
    }
    setError(null);
    try {
      const res = await api.validatePath(trimmed);
      setPathCheck(res);
      if (!name.trim() && res.suggestedLabel) {
        setName(res.suggestedLabel);
      }
    } catch (err) {
      setPathCheck(null);
      setError(err instanceof Error ? err.message : 'Pfad konnte nicht geprüft werden.');
    }
  };

  const handleNativeFolderPick = async () => {
    setPickingNative(true);
    setError(null);
    try {
      const res = await api.pickFolderNative(initialPath || undefined);
      if (res.path) {
        await validateAndApplyPath(res.path);
      } else if (!res.supported) {
        setFolderBrowserOpen(true);
      }
    } catch {
      setFolderBrowserOpen(true);
    } finally {
      setPickingNative(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Bitte gib einen Projektnamen ein.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      if (mode === 'create') {
        const created = await api.createProject({
          name: name.trim(),
          description: description.trim(),
          icon: 'folder',
          pinned,
          defaultEngine: 'claude',
          defaultModel: model,
          defaultEffort: effort,
          permissionProfile,
        });

        if (initialPath.trim()) {
          const check = pathCheck ?? (await api.validatePath(initialPath.trim()));
          await api.addTarget(created.id, {
            label: check.suggestedLabel || created.name,
            kind: check.isGitRepo ? 'git_repo' : 'local_folder',
            path: initialPath.trim(),
            repoSlug: check.detectedRepoSlug,
            isDefault: true,
          });
          const refreshed = (await api.listProjects()).projects.find((p) => p.id === created.id);
          onSaved(refreshed ?? created);
        } else {
          onSaved(created);
        }
      } else if (initialProject) {
        const updated = await api.updateProject(initialProject.id, {
          name: name.trim(),
          description: description.trim(),
          pinned,
          defaultModel: model,
          defaultEffort: effort,
          permissionProfile,
        });
        onSaved(updated);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasModelOption = models.some((m) => m.id === model);

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-[#f2f0ea]">
                {mode === 'create' ? 'Neues Projekt anlegen' : 'Projekt bearbeiten'}
              </h2>
              <p className="text-[12px] text-[#8a867e] mt-0.5">
                Verknüpfe einen lokalen Ordner oder direkt ein GitHub-Repository.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {error && (
              <div className="p-3 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12.5px] text-[#e88c84]">
                {error}
              </div>
            )}

            {mode === 'create' && (
              <div className="p-3.5 rounded-xl bg-[#141413] border border-white/[0.08] space-y-2.5">
                <div className="text-[12px] font-medium text-[#d8d5ce]">
                  Lokaler Ordner oder GitHub-Repo
                </div>

                {/* Quick Pick Buttons */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleNativeFolderPick()}
                    disabled={pickingNative}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[12px] font-medium text-[#f2f0ea] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {pickingNative ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d97757]" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-[#d97757]" />
                    )}
                    Ordner wählen…
                  </button>

                  <button
                    type="button"
                    onClick={() => setFolderBrowserOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[12px] font-medium text-[#eceae4] transition-colors cursor-pointer"
                  >
                    <FolderSearch className="w-3.5 h-3.5 text-[#a8a49b]" />
                    Browser
                  </button>

                  <button
                    type="button"
                    onClick={() => setGithubModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#242320] hover:bg-[#2f2e2a] border border-white/[0.08] text-[12px] font-medium text-[#f2f0ea] transition-colors cursor-pointer"
                  >
                    <Github className="w-3.5 h-3.5 text-[#6bb88b]" />
                    Aus GitHub
                  </button>
                </div>

                {/* Selected Path Input (editable if desired) */}
                <input
                  type="text"
                  value={initialPath}
                  onChange={(e) => {
                    setInitialPath(e.target.value);
                    setPathCheck(null);
                  }}
                  onBlur={() => {
                    if (initialPath.trim()) void validateAndApplyPath(initialPath);
                  }}
                  placeholder="Gewählter Pfad erscheint hier (oder direkt einfügen)"
                  className="w-full bg-[#1b1a18] border border-white/[0.09] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-1.5 text-[12px] font-mono text-[#eceae4] placeholder:text-[#66625b]"
                />

                {pathCheck && (
                  <div
                    className={`flex items-center gap-2 text-[11.5px] ${
                      pathCheck.exists && pathCheck.isDirectory
                        ? 'text-[#6bb88b]'
                        : 'text-[#e0a853]'
                    }`}
                  >
                    {pathCheck.exists && pathCheck.isDirectory ? (
                      <>
                        {pathCheck.isGitRepo ? (
                          <FolderGit2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          Ordner gefunden
                          {pathCheck.isGitRepo ? ' · Git-Repo erkannt' : ''}
                          {pathCheck.detectedRepoSlug ? ` (${pathCheck.detectedRepoSlug})` : ''}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Pfad existiert lokal nicht als Ordner.</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                Projektname
              </label>
              <input
                type="text"
                required
                autoFocus={mode === 'edit'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Wird automatisch aus Ordner/Repo übernommen oder frei wählbar"
                className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2 text-[13px] text-[#eceae4] placeholder:text-[#66625b]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                Kurzbeschreibung <span className="text-[#76726a] font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Woran arbeitest du in diesem Projekt?"
                className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2 text-[13px] text-[#eceae4] placeholder:text-[#66625b]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                  Standard-Modell
                </label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-2 text-[12.5px] text-[#eceae4]"
                >
                  {!hasModelOption && <option value={model}>{model}</option>}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                  Berechtigungsprofil
                </label>
                <select
                  value={permissionProfile}
                  onChange={(e) => setPermissionProfile(e.target.value as PermissionProfile)}
                  className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-2 text-[12.5px] text-[#eceae4]"
                >
                  {PERMISSION_PROFILES.map((prof) => (
                    <option key={prof} value={prof}>
                      {PERMISSION_PROFILE_META[prof].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <p className="text-[11.5px] text-[#8a867e] leading-relaxed">
              {PERMISSION_PROFILE_META[permissionProfile].description}
            </p>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[12px] font-medium text-[#d8d5ce]">Standard-Effort</div>
                <div className="text-[11px] text-[#7c7870]">
                  Denktiefe für Koordinator & neue Threads
                </div>
              </div>
              <EffortSelector value={effort} onChange={setEffort} size="md" />
            </div>

            <label className="flex items-center gap-2 text-[12.5px] text-[#d8d5ce] cursor-pointer">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="rounded border-white/20 bg-[#141413] accent-[#d97757]"
              />
              Oben in der Sidebar anpinnen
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
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-50 text-[#141413] text-[12.5px] font-semibold transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {submitting ? 'Speichere…' : mode === 'create' ? 'Projekt erstellen' : 'Speichern'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {folderBrowserOpen && (
        <FolderPickerModal
          initialPath={initialPath || undefined}
          onSelect={(picked) => void validateAndApplyPath(picked)}
          onClose={() => setFolderBrowserOpen(false)}
        />
      )}

      {githubModalOpen && (
        <GitHubRepoModal
          onSelected={({ localPath, repoName }) => {
            if (!name.trim()) setName(repoName);
            void validateAndApplyPath(localPath);
          }}
          onClose={() => setGithubModalOpen(false)}
        />
      )}
    </>
  );
}
