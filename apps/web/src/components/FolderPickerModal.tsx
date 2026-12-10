import { useEffect, useState } from 'react';
import {
  ArrowUp,
  Check,
  Folder,
  FolderGit2,
  FolderOpen,
  HardDrive,
  Loader2,
  X,
} from 'lucide-react';
import { api, type BrowseDirectoryResult } from '../api/client';

interface FolderPickerModalProps {
  initialPath?: string;
  title?: string;
  onSelect: (folderPath: string) => void;
  onClose: () => void;
}

export function FolderPickerModal({
  initialPath,
  title = 'Lokalen Ordner auswählen',
  onSelect,
  onClose,
}: FolderPickerModalProps) {
  const [data, setData] = useState<BrowseDirectoryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [nativeLoading, setNativeLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (dirPath?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.browseDirectory(dirPath);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ordner konnte nicht gelesen werden.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDir(initialPath);
  }, [initialPath]);

  const handleNativeDialog = async () => {
    setNativeLoading(true);
    setError(null);
    try {
      const res = await api.pickFolderNative(
        data && !data.isRootList ? data.currentPath : initialPath,
      );
      if (res.path) {
        onSelect(res.path);
        onClose();
      } else if (!res.supported && res.error) {
        setError(res.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'System-Dialog fehlgeschlagen.');
    } finally {
      setNativeLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-[#d97757] shrink-0" />
            <h3 className="text-[14px] font-semibold text-[#f2f0ea] truncate">{title}</h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleNativeDialog()}
              disabled={nativeLoading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#262522] hover:bg-[#32312d] text-[11.5px] text-[#eceae4] transition-colors cursor-pointer disabled:opacity-50"
            >
              {nativeLoading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <HardDrive className="w-3 h-3 text-[#d97757]" />
              )}
              Windows-Dialog öffnen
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

        {/* Quick Paths */}
        {data && data.quickPaths.length > 0 && (
          <div className="px-4 py-2 border-b border-white/[0.07] bg-[#161614] flex items-center gap-1.5 flex-wrap">
            {data.quickPaths.map((q) => (
              <button
                key={q.path}
                type="button"
                onClick={() => void loadDir(q.path)}
                className="px-2 py-0.5 rounded bg-[#22211e] hover:bg-[#2d2c28] text-[11px] text-[#cfcbb8] transition-colors cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>
        )}

        {/* Current Path Bar */}
        <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center gap-2 bg-[#141413]">
          <button
            type="button"
            disabled={!data?.parentPath || loading}
            onClick={() => data?.parentPath && void loadDir(data.parentPath)}
            title="Übergeordneter Ordner"
            className="p-1.5 rounded-md bg-[#22211e] hover:bg-[#2c2b27] disabled:opacity-35 text-[#eceae4] cursor-pointer shrink-0"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <div className="flex-1 font-mono text-[12px] text-[#dcd9d0] truncate">
            {data?.currentPath ?? 'Lade…'}
          </div>
        </div>

        {error && (
          <div className="mx-4 mt-3 p-2.5 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12px] text-[#e88c84]">
            {error}
          </div>
        )}

        {/* Directory Entries */}
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5 min-h-[260px]">
          {loading ? (
            <div className="h-48 flex items-center justify-center gap-2 text-[12.5px] text-[#8a867e]">
              <Loader2 className="w-4 h-4 animate-spin text-[#d97757]" />
              Lese Verzeichnis…
            </div>
          ) : data && data.entries.length > 0 ? (
            data.entries.map((entry) => (
              <div
                key={entry.path}
                className="group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-[#242320] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => void loadDir(entry.path)}
                  className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                >
                  {entry.isGitRepo ? (
                    <FolderGit2 className="w-4 h-4 text-[#d97757] shrink-0" />
                  ) : (
                    <Folder className="w-4 h-4 text-[#8f8b83] shrink-0" />
                  )}
                  <span className="text-[13px] text-[#eceae4] truncate">{entry.name}</span>
                  {entry.isGitRepo && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#d97757]/15 text-[#e68a6b] font-mono shrink-0">
                      Git
                    </span>
                  )}
                </button>

                {!data.isRootList && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(entry.path);
                      onClose();
                    }}
                    className="opacity-0 group-hover:opacity-100 px-2 py-1 rounded bg-[#d97757]/18 hover:bg-[#d97757] text-[#e68a6b] hover:text-[#141413] text-[11px] font-medium transition-all cursor-pointer shrink-0"
                  >
                    Wählen
                  </button>
                )}
              </div>
            ))
          ) : (
            <div className="h-40 flex items-center justify-center text-[12.5px] text-[#7c7870]">
              Keine Unterordner in diesem Verzeichnis
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/[0.08] bg-[#161614] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#7c7870] truncate">
            Klicke einen Ordner an zum Öffnen oder wähle den aktuellen Ordner.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-[12px] text-[#a8a49b] hover:text-[#eceae4] hover:bg-white/[0.05] cursor-pointer"
            >
              Abbrechen
            </button>
            <button
              type="button"
              disabled={!data || data.isRootList}
              onClick={() => {
                if (data && !data.isRootList) {
                  onSelect(data.currentPath);
                  onClose();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-40 text-[#141413] text-[12px] font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              Diesen Ordner wählen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
