import fs from 'node:fs';
import path from 'node:path';
import type { ProjectContextFilesDto } from '@forgedesk/shared';

const DEFAULT_INSTRUCTIONS = `# Projekt-Anweisungen (INSTRUCTIONS.md)

- Antworte klar und präzise auf Deutsch.
- Prüfe vor größeren Änderungen bestehende Konventionen im Repository.
`;

const DEFAULT_MEMORY = `# Projekt-Wissen (MEMORY.md)

Hier pflegen du und der Koordinator wichtige Architekturentscheidungen, Umgebungsdetails und offene Punkte.
`;

export class ProjectContextStore {
  constructor(private readonly dataDir: string) {}

  private getProjectDir(projectId: string): string {
    const dir = path.join(this.dataDir, 'projects', projectId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private getPaths(projectId: string) {
    const dir = this.getProjectDir(projectId);
    return {
      instructionsPath: path.join(dir, 'INSTRUCTIONS.md'),
      memoryPath: path.join(dir, 'MEMORY.md'),
    };
  }

  readAll(projectId: string): ProjectContextFilesDto {
    const { instructionsPath, memoryPath } = this.getPaths(projectId);
    if (!fs.existsSync(instructionsPath)) {
      fs.writeFileSync(instructionsPath, DEFAULT_INSTRUCTIONS, 'utf8');
    }
    if (!fs.existsSync(memoryPath)) {
      fs.writeFileSync(memoryPath, DEFAULT_MEMORY, 'utf8');
    }

    return {
      instructions: fs.readFileSync(instructionsPath, 'utf8'),
      memory: fs.readFileSync(memoryPath, 'utf8'),
      instructionsPath,
      memoryPath,
    };
  }

  writeInstructions(projectId: string, content: string): ProjectContextFilesDto {
    const { instructionsPath } = this.getPaths(projectId);
    fs.writeFileSync(instructionsPath, content, 'utf8');
    return this.readAll(projectId);
  }

  writeMemory(projectId: string, content: string): ProjectContextFilesDto {
    const { memoryPath } = this.getPaths(projectId);
    fs.writeFileSync(memoryPath, content, 'utf8');
    return this.readAll(projectId);
  }

  upsertMemorySection(projectId: string, section: string, content: string): ProjectContextFilesDto {
    const current = this.readAll(projectId).memory;
    const heading = `## ${section.trim()}`;
    const body = content.trim();
    const lines = current.split(/\r?\n/);

    const startIdx = lines.findIndex(
      (line) => line.trim().toLowerCase() === heading.toLowerCase(),
    );

    if (startIdx === -1) {
      const next = `${current.trimEnd()}\n\n${heading}\n\n${body}\n`;
      return this.writeMemory(projectId, next);
    }

    let endIdx = lines.length;
    for (let i = startIdx + 1; i < lines.length; i++) {
      if (/^##\s+/.test(lines[i] ?? '')) {
        endIdx = i;
        break;
      }
    }

    const updatedLines = [
      ...lines.slice(0, startIdx),
      heading,
      '',
      body,
      '',
      ...lines.slice(endIdx),
    ];
    return this.writeMemory(projectId, `${updatedLines.join('\n').trimEnd()}\n`);
  }
}
