import { useState, type FormEvent } from 'react';
import { AlertCircle, Copy, FolderGit2, Loader2, X } from 'lucide-react';
import type { ProjectDto } from '@forgedesk/shared';
import { api } from '../api/client';

interface CloneProjectModalProps {
  project: ProjectDto;
  onClose: () => void;
  onCloned: (cloned: ProjectDto) => void;
}

export function CloneProjectModal({ project, onClose, onCloned }: CloneProjectModalProps) {
  const [name, setName] = useState(`${project.name} (Kopie)`);
  const [includeInstructions, setIncludeInstructions] = useState(true);
  const [includeMemory, setIncludeMemory] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Bitte gib einen Namen für die Kopie ein.');
      return;
    }

    setCloning(true);
    setError(null);
    try {
      const cloned = await api.cloneProject(project.id, {
        name: name.trim(),
        includeInstructions,
        includeMemory,
      });
      onCloned(cloned);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Projekt konnte nicht kopiert werden.');
    } finally {
      setCloning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Copy className="w-4 h-4 text-[#d97757]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#f2f0ea]">Projekt duplizieren</h2>
              <p className="text-[12px] text-[#8a867e] mt-0.5">
                Startet leer – ohne alten Chatverlauf und ohne Threads.
              </p>
            </div>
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
            <div className="p-3 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12.5px] text-[#e88c84] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
              Name der Projekt-Kopie
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2 text-[13px] text-[#eceae4]"
            />
          </div>

          <div className="p-3 rounded-lg bg-[#141413] border border-white/[0.08] space-y-2 text-[12px]">
            <div className="flex items-center gap-2 text-[#cfcbb8]">
              <FolderGit2 className="w-3.5 h-3.5 text-[#d97757] shrink-0" />
              <span>
                Übernimmt alle <strong>{project.targets.length}</strong> verknüpften Ordner/Repos &
                Einstellungen
              </span>
            </div>
            <div className="pt-1 space-y-1.5 border-t border-white/[0.06]">
              <label className="flex items-center gap-2 text-[#b5b1a8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInstructions}
                  onChange={(e) => setIncludeInstructions(e.target.checked)}
                  className="accent-[#d97757] rounded"
                />
                <span>
                  <span className="font-mono text-[11.5px] text-[#eceae4]">INSTRUCTIONS.md</span>{' '}
                  kopieren
                </span>
              </label>
              <label className="flex items-center gap-2 text-[#b5b1a8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMemory}
                  onChange={(e) => setIncludeMemory(e.target.checked)}
                  className="accent-[#d97757] rounded"
                />
                <span>
                  <span className="font-mono text-[11.5px] text-[#eceae4]">MEMORY.md</span> kopieren
                  (Standard: aus für frischen Test)
                </span>
              </label>
            </div>
          </div>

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
              disabled={cloning || !name.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-50 text-[#141413] text-[12.5px] font-semibold transition-colors cursor-pointer"
            >
              {cloning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5" />}
              {cloning ? 'Kopiere…' : 'Leere Kopie erstellen'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
