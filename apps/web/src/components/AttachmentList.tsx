import { FileText, X } from 'lucide-react';
import type { AttachmentDto } from '@forgedesk/shared';
import { api } from '../api/client';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Datei konnte nicht gelesen werden.'));
      }
    };
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadFilesToProject(
  projectId: string,
  files: File[],
): Promise<AttachmentDto[]> {
  const uploaded: AttachmentDto[] = [];
  for (const file of files) {
    const base64Data = await readFileAsBase64(file);
    const fallbackName = file.type.startsWith('image/')
      ? `screenshot-${Date.now()}.${file.type.split('/')[1] || 'png'}`
      : `datei-${Date.now()}.bin`;
    const dto = await api.uploadAttachment(projectId, {
      fileName: file.name || fallbackName,
      mimeType: file.type || 'application/octet-stream',
      base64Data,
    });
    uploaded.push(dto);
  }
  return uploaded;
}

export function extractAttachmentsFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
): AttachmentDto[] {
  if (!metadata || !Array.isArray(metadata.attachments)) return [];
  return metadata.attachments.filter(
    (item): item is AttachmentDto =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as AttachmentDto).fileName === 'string' &&
      typeof (item as AttachmentDto).previewUrl === 'string',
  );
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

export function ComposerAttachments({
  attachments,
  onRemove,
}: {
  attachments: AttachmentDto[];
  onRemove: (id: string) => void;
}) {
  if (attachments.length === 0) return null;

  return (
    <div className="px-3 pt-2.5 flex items-center gap-2 flex-wrap">
      {attachments.map((att) => (
        <div
          key={att.id}
          className="group relative inline-flex items-center gap-2 rounded-lg bg-[#141413] border border-white/[0.1] pr-2 overflow-hidden max-w-[220px]"
        >
          {att.isImage ? (
            <img
              src={att.previewUrl}
              alt={att.fileName}
              className="w-10 h-10 object-cover shrink-0 bg-black/40"
            />
          ) : (
            <div className="w-9 h-9 flex items-center justify-center bg-white/[0.04] text-[#d97757] shrink-0">
              <FileText className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0 py-1">
            <div className="text-[11px] font-medium text-[#eceae4] truncate">{att.fileName}</div>
            <div className="text-[10px] font-mono text-[#7c7870]">{formatFileSize(att.size)}</div>
          </div>
          <button
            type="button"
            onClick={() => onRemove(att.id)}
            title="Anhang entfernen"
            className="p-0.5 rounded text-[#8a867e] hover:text-[#f4f2ec] hover:bg-white/[0.1] shrink-0 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function MessageAttachments({ attachments }: { attachments: AttachmentDto[] }) {
  if (attachments.length === 0) return null;

  return (
    <div className="mt-2 flex items-start gap-2 flex-wrap">
      {attachments.map((att) =>
        att.isImage ? (
          <a
            key={att.id}
            href={att.previewUrl}
            target="_blank"
            rel="noreferrer"
            title={`${att.fileName} in voller Größe öffnen`}
            className="block rounded-lg overflow-hidden border border-[#d97757]/35 hover:border-[#d97757]/75 transition-colors bg-black/30"
          >
            <img
              src={att.previewUrl}
              alt={att.fileName}
              className="max-h-40 max-w-[240px] object-contain"
            />
          </a>
        ) : (
          <a
            key={att.id}
            href={att.previewUrl}
            target="_blank"
            rel="noreferrer"
            title={att.localPath}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1d1714] border border-[#d97757]/30 hover:border-[#d97757]/60 text-[11.5px] text-[#f4dfd6] transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-[#f0a084] shrink-0" />
            <span className="truncate max-w-[180px]">{att.fileName}</span>
            <span className="text-[10px] font-mono text-[#c99b88]">
              ({formatFileSize(att.size)})
            </span>
          </a>
        ),
      )}
    </div>
  );
}
