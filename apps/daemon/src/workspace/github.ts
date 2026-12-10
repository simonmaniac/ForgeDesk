import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface GitHubStatusDto {
  ghInstalled: boolean;
  authenticated: boolean;
  username: string | null;
  name: string | null;
  error?: string;
}

export interface GitHubRepoDto {
  name: string;
  nameWithOwner: string;
  description: string;
  url: string;
  isPrivate: boolean;
  defaultBranch: string | null;
  updatedAt: string;
}

export interface GitHubCloneResultDto {
  repoSlug: string;
  targetPath: string;
  alreadyExisted: boolean;
}

interface RawGhRepo {
  name: string;
  nameWithOwner: string;
  description?: string | null;
  url: string;
  isPrivate?: boolean;
  defaultBranchRef?: { name?: string } | null;
  updatedAt?: string;
}

export async function getGitHubStatus(): Promise<GitHubStatusDto> {
  try {
    await execFileAsync('gh', ['--version'], {
      encoding: 'utf8',
      timeout: 5000,
    });
  } catch {
    return {
      ghInstalled: false,
      authenticated: false,
      username: null,
      name: null,
      error: 'GitHub CLI (gh) ist nicht installiert. Installiere sie z. B. per: winget install GitHub.cli',
    };
  }

  try {
    const { stdout } = await execFileAsync('gh', ['api', 'user'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    const parsed = JSON.parse(stdout) as { login?: string; name?: string | null };
    return {
      ghInstalled: true,
      authenticated: Boolean(parsed.login),
      username: parsed.login ?? null,
      name: parsed.name ?? null,
    };
  } catch {
    return {
      ghInstalled: true,
      authenticated: false,
      username: null,
      name: null,
      error: 'GitHub CLI ist noch nicht angemeldet. Bitte einmalig in PowerShell ausführen: gh auth login',
    };
  }
}

export async function listGitHubRepos(search?: string, limit = 100): Promise<GitHubRepoDto[]> {
  const { stdout } = await execFileAsync(
    'gh',
    [
      'repo',
      'list',
      '--limit',
      String(Math.min(Math.max(limit, 1), 200)),
      '--json',
      'name,nameWithOwner,description,url,isPrivate,defaultBranchRef,updatedAt',
    ],
    {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );

  const raw = JSON.parse(stdout) as RawGhRepo[];
  const q = search?.trim().toLowerCase() ?? '';

  return raw
    .map((repo) => ({
      name: repo.name,
      nameWithOwner: repo.nameWithOwner,
      description: repo.description ?? '',
      url: repo.url,
      isPrivate: Boolean(repo.isPrivate),
      defaultBranch: repo.defaultBranchRef?.name ?? null,
      updatedAt: repo.updatedAt ?? new Date().toISOString(),
    }))
    .filter((repo) => {
      if (!q) return true;
      return (
        repo.nameWithOwner.toLowerCase().includes(q) ||
        repo.description.toLowerCase().includes(q)
      );
    });
}

export async function cloneGitHubRepo(params: {
  repoSlug: string;
  baseDir: string;
}): Promise<GitHubCloneResultDto> {
  const repoSlug = params.repoSlug.trim();
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repoSlug)) {
    throw new Error(`Ungültiger GitHub-Repo-Name: "${repoSlug}"`);
  }

  const baseDir = path.resolve(params.baseDir.trim());
  fs.mkdirSync(baseDir, { recursive: true });

  const repoName = repoSlug.split('/')[1]!;
  const targetPath = path.join(baseDir, repoName);

  if (fs.existsSync(targetPath)) {
    const isGit = fs.existsSync(path.join(targetPath, '.git'));
    if (isGit) {
      return {
        repoSlug,
        targetPath,
        alreadyExisted: true,
      };
    }
    throw new Error(
      `Der Zielordner "${targetPath}" existiert bereits, ist aber kein Git-Repository. Bitte wähle einen anderen Basisordner.`,
    );
  }

  await execFileAsync('gh', ['repo', 'clone', repoSlug, targetPath], {
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 8 * 1024 * 1024,
  });

  return {
    repoSlug,
    targetPath,
    alreadyExisted: false,
  };
}
