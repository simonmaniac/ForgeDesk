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
  owner: string;
  ownerType: 'User' | 'Organization';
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

interface RawRestRepo {
  name: string;
  full_name: string;
  owner?: {
    login?: string;
    type?: string;
  } | null;
  description?: string | null;
  html_url: string;
  private?: boolean;
  default_branch?: string | null;
  updated_at?: string;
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

function mapRestRepo(repo: RawRestRepo): GitHubRepoDto {
  const owner = repo.owner?.login || repo.full_name.split('/')[0] || '';
  const ownerType = repo.owner?.type === 'Organization' ? 'Organization' : 'User';
  return {
    name: repo.name,
    nameWithOwner: repo.full_name,
    owner,
    ownerType,
    description: repo.description ?? '',
    url: repo.html_url,
    isPrivate: Boolean(repo.private),
    defaultBranch: repo.default_branch ?? null,
    updatedAt: repo.updated_at ?? new Date().toISOString(),
  };
}

export async function listGitHubRepos(search?: string, limit = 300): Promise<GitHubRepoDto[]> {
  const repoMap = new Map<string, GitHubRepoDto>();

  // 1. Primary: GitHub REST /user/repos includes personal repos, collaborator repos, AND all organization repos
  try {
    const { stdout } = await execFileAsync(
      'gh',
      [
        'api',
        'user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100',
        '--paginate',
        '--slurp',
      ],
      {
        encoding: 'utf8',
        timeout: 20_000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );

    const parsed = JSON.parse(stdout) as RawRestRepo[][] | RawRestRepo[];
    const flat: RawRestRepo[] = Array.isArray(parsed[0])
      ? (parsed as RawRestRepo[][]).flat()
      : (parsed as RawRestRepo[]);

    for (const r of flat) {
      if (r?.full_name) {
        repoMap.set(r.full_name.toLowerCase(), mapRestRepo(r));
      }
    }
  } catch {
    // Fallback to gh repo list below if REST call fails
  }

  // 2. Also query explicit organizations (in case an org repo wasn't included in /user/repos)
  try {
    const { stdout: orgsOut } = await execFileAsync('gh', ['api', 'user/orgs?per_page=100'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    const orgs = JSON.parse(orgsOut) as Array<{ login?: string }>;
    await Promise.all(
      orgs
        .map((o) => o.login)
        .filter((login): login is string => Boolean(login))
        .map(async (orgLogin) => {
          try {
            const { stdout: orgReposOut } = await execFileAsync(
              'gh',
              ['api', `orgs/${orgLogin}/repos?sort=updated&per_page=100`, '--paginate', '--slurp'],
              {
                encoding: 'utf8',
                timeout: 15_000,
                maxBuffer: 8 * 1024 * 1024,
              },
            );
            const parsed = JSON.parse(orgReposOut) as RawRestRepo[][] | RawRestRepo[];
            const flat: RawRestRepo[] = Array.isArray(parsed[0])
              ? (parsed as RawRestRepo[][]).flat()
              : (parsed as RawRestRepo[]);
            for (const r of flat) {
              if (r?.full_name) {
                repoMap.set(r.full_name.toLowerCase(), {
                  ...mapRestRepo(r),
                  owner: r.owner?.login || orgLogin,
                  ownerType: 'Organization',
                });
              }
            }
          } catch {
            // Skip org if token lacks read:org permission for it
          }
        }),
    );
  } catch {
    // Ignore org list errors
  }

  // 3. Fallback if map is still empty
  if (repoMap.size === 0) {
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
    for (const repo of raw) {
      const owner = repo.nameWithOwner.split('/')[0] || '';
      repoMap.set(repo.nameWithOwner.toLowerCase(), {
        name: repo.name,
        nameWithOwner: repo.nameWithOwner,
        owner,
        ownerType: 'User',
        description: repo.description ?? '',
        url: repo.url,
        isPrivate: Boolean(repo.isPrivate),
        defaultBranch: repo.defaultBranchRef?.name ?? null,
        updatedAt: repo.updatedAt ?? new Date().toISOString(),
      });
    }
  }

  const q = search?.trim().toLowerCase() ?? '';
  return Array.from(repoMap.values())
    .filter((repo) => {
      if (!q) return true;
      return (
        repo.nameWithOwner.toLowerCase().includes(q) ||
        repo.owner.toLowerCase().includes(q) ||
        repo.description.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}

function extractExecError(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { stderr?: string; stdout?: string; message?: string; killed?: boolean; signal?: string };
    const stderr = (e.stderr ?? '').trim();
    const stdout = (e.stdout ?? '').trim();
    if (e.killed) {
      return `Zeitüberschreitung beim Klonen (Timeout). ${stderr || stdout}`.trim();
    }
    if (stderr) return stderr;
    if (stdout) return stdout;
    if (e.message) return e.message;
  }
  return String(err);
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

  const cloneEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
  };

  const cleanupPartial = () => {
    try {
      if (fs.existsSync(targetPath)) {
        fs.rmSync(targetPath, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup errors
    }
  };

  // Attempt 1: gh repo clone with core.longpaths=true (crucial for .NET/Windows repos)
  try {
    await execFileAsync(
      'gh',
      ['repo', 'clone', repoSlug, targetPath, '--', '-c', 'core.longpaths=true'],
      {
        encoding: 'utf8',
        timeout: 300_000,
        maxBuffer: 16 * 1024 * 1024,
        env: cloneEnv,
      },
    );
    return {
      repoSlug,
      targetPath,
      alreadyExisted: false,
    };
  } catch (firstErr) {
    const firstDetail = extractExecError(firstErr);
    cleanupPartial();

    // Attempt 2: Configure gh as git credential helper and retry via HTTPS (handles missing git auth or unconfigured SSH keys)
    try {
      await execFileAsync('gh', ['auth', 'setup-git'], {
        encoding: 'utf8',
        timeout: 15_000,
        env: cloneEnv,
      }).catch(() => {});

      await execFileAsync(
        'git',
        ['clone', '-c', 'core.longpaths=true', `https://github.com/${repoSlug}.git`, targetPath],
        {
          encoding: 'utf8',
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
          env: cloneEnv,
        },
      );
      return {
        repoSlug,
        targetPath,
        alreadyExisted: false,
      };
    } catch (secondErr) {
      cleanupPartial();
      const secondDetail = extractExecError(secondErr);
      throw new Error(
        `Klonen von ${repoSlug} fehlgeschlagen:\n${secondDetail || firstDetail}`,
      );
    }
  }
}
