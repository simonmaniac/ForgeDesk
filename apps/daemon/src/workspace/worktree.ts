import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface CreatedWorktree {
  worktreePath: string;
  branchName: string;
}

function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return cleaned || 'task';
}

export class GitWorktreeManager {
  constructor(private readonly dataDir: string) {}

  createWorktree(repoPath: string, title: string): CreatedWorktree | null {
    const resolvedRepo = path.resolve(repoPath);
    if (!fs.existsSync(path.join(resolvedRepo, '.git'))) {
      return null;
    }

    // Verify repository has at least one commit (HEAD exists)
    try {
      execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
        cwd: resolvedRepo,
        stdio: 'ignore',
        timeout: 5000,
      });
    } catch {
      return null;
    }

    const shortId = crypto.randomBytes(3).toString('hex');
    const slug = `${slugify(title)}-${shortId}`;
    const branchName = `forgedesk/${slug}`;
    const repoName = path.basename(resolvedRepo).replace(/[^a-zA-Z0-9._-]/g, '_');
    const worktreeRoot = path.join(this.dataDir, 'worktrees', repoName);
    fs.mkdirSync(worktreeRoot, { recursive: true });
    const worktreePath = path.join(worktreeRoot, slug);

    try {
      execFileSync('git', ['worktree', 'add', '-b', branchName, worktreePath, 'HEAD'], {
        cwd: resolvedRepo,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 20_000,
      });
      return { worktreePath, branchName };
    } catch {
      return null;
    }
  }

  removeWorktree(repoPath: string | null, worktreePath: string | null): void {
    if (!worktreePath) return;
    if (repoPath && fs.existsSync(path.join(repoPath, '.git'))) {
      try {
        execFileSync('git', ['worktree', 'remove', '--force', worktreePath], {
          cwd: repoPath,
          stdio: 'ignore',
          timeout: 15_000,
        });
        return;
      } catch {
        // Fallback below
      }
    }
    try {
      if (fs.existsSync(worktreePath)) {
        fs.rmSync(worktreePath, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup failures (e.g. locked file on Windows)
    }
  }
}
