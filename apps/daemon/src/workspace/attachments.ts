import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AttachmentDto } from '@forgedesk/shared';

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw).trim();
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return cleaned.slice(0, 120) || 'attachment.bin';
}

function inferMimeFromExt(fileName: string, provided?: string): string {
  if (provided && provided !== 'application/octet-stream') {
    return provided === 'image/jpg' ? 'image/jpeg' : provided;
  }
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.pdf':
      return 'application/pdf';
    case '.json':
      return 'application/json';
    case '.md':
      return 'text/markdown';
    case '.txt':
    case '.log':
      return 'text/plain';
    case '.csv':
      return 'text/csv';
    default:
      return provided || 'application/octet-stream';
  }
}

export class AttachmentStore {
  private readonly uploadsRoot: string;

  constructor(dataDir: string) {
    this.uploadsRoot = path.join(dataDir, 'uploads');
  }

  getProjectUploadsDir(projectId: string): string {
    const safeProject = path.basename(projectId);
    return path.join(this.uploadsRoot, safeProject);
  }

  saveBase64(
    projectId: string,
    input: { fileName: string; mimeType?: string; base64Data: string },
  ): AttachmentDto {
    const rawBase64 = input.base64Data.includes(',')
      ? input.base64Data.slice(input.base64Data.indexOf(',') + 1)
      : input.base64Data;

    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0) {
      throw new Error('Die angehängte Datei ist leer.');
    }
    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new Error('Datei ist zu groß (maximal 15 MB pro Anhang).');
    }

    const dir = this.getProjectUploadsDir(projectId);
    fs.mkdirSync(dir, { recursive: true });

    const id = crypto.randomUUID();
    const safeName = sanitizeFileName(input.fileName);
    const storedName = `${id.slice(0, 8)}-${safeName}`;
    const localPath = path.join(dir, storedName);
    fs.writeFileSync(localPath, buffer);

    const mimeType = inferMimeFromExt(safeName, input.mimeType);
    const isImage = IMAGE_MIME_TYPES.has(mimeType.toLowerCase());

    return {
      id,
      projectId,
      storedName,
      fileName: input.fileName.trim() || safeName,
      mimeType,
      size: buffer.length,
      localPath,
      previewUrl: `/api/attachments/${encodeURIComponent(projectId)}/${encodeURIComponent(storedName)}`,
      isImage,
    };
  }

  resolveAttachmentFile(
    projectId: string,
    storedName: string,
  ): { filePath: string; mimeType: string } | null {
    const safeProject = path.basename(projectId);
    const safeStored = path.basename(storedName);
    if (safeProject !== projectId || safeStored !== storedName) {
      return null;
    }

    const dir = path.resolve(this.uploadsRoot, safeProject);
    const filePath = path.resolve(dir, safeStored);
    if (!filePath.startsWith(dir + path.sep)) {
      return null;
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return null;
    }

    return {
      filePath,
      mimeType: inferMimeFromExt(safeStored),
    };
  }
}
