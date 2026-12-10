import type {
  CreateProjectInput,
  CreateTargetInput,
  CreateThreadInput,
  ModelDefinition,
  ProjectDto,
  ProjectTargetDto,
  SettingsStatusDto,
  SteerThreadInput,
  TestKeyResultDto,
  ThreadDto,
  ThreadEventDto,
  UpdateProjectInput,
  UpdateSettingsInput,
  UsageSummaryDto,
} from '@forgedesk/shared';

export interface PathValidationResult {
  normalizedPath: string;
  exists: boolean;
  isDirectory: boolean;
  isGitRepo: boolean;
  suggestedLabel: string;
  detectedRepoSlug: string | null;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isGitRepo: boolean;
}

export interface BrowseDirectoryResult {
  currentPath: string;
  parentPath: string | null;
  isRootList: boolean;
  entries: DirectoryEntry[];
  quickPaths: Array<{ label: string; path: string }>;
}

export interface PickFolderResult {
  supported: boolean;
  cancelled: boolean;
  path: string | null;
  error?: string;
}

export interface GitHubStatus {
  ghInstalled: boolean;
  authenticated: boolean;
  username: string | null;
  name: string | null;
  error?: string;
}

export interface GitHubRepo {
  name: string;
  nameWithOwner: string;
  description: string;
  url: string;
  isPrivate: boolean;
  defaultBranch: string | null;
  updatedAt: string;
}

export interface GitHubCloneResult {
  repoSlug: string;
  targetPath: string;
  alreadyExisted: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Ignore JSON parse error
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const api = {
  getModels: (refresh = false) =>
    request<{ models: ModelDefinition[]; source: 'live' | 'fallback' }>(
      refresh ? '/api/models?refresh=1' : '/api/models',
    ),
  getSettings: () => request<SettingsStatusDto>('/api/settings'),
  updateSettings: (input: UpdateSettingsInput) =>
    request<SettingsStatusDto>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  testApiKey: (apiKey?: string) =>
    request<TestKeyResultDto>('/api/settings/test-key', {
      method: 'POST',
      body: JSON.stringify(apiKey ? { apiKey } : {}),
    }),
  getUsage: () => request<UsageSummaryDto>('/api/usage'),
  validatePath: (path: string) =>
    request<PathValidationResult>('/api/fs/validate', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),
  browseDirectory: (dirPath?: string) =>
    request<BrowseDirectoryResult>(
      dirPath ? `/api/fs/browse?path=${encodeURIComponent(dirPath)}` : '/api/fs/browse',
    ),
  pickFolderNative: (initialDir?: string) =>
    request<PickFolderResult>('/api/fs/pick-folder', {
      method: 'POST',
      body: JSON.stringify(initialDir ? { initialDir } : {}),
    }),
  getGitHubStatus: () => request<GitHubStatus>('/api/github/status'),
  listGitHubRepos: (search?: string) =>
    request<{ repos: GitHubRepo[] }>(
      search ? `/api/github/repos?search=${encodeURIComponent(search)}` : '/api/github/repos',
    ),
  cloneGitHubRepo: (repoSlug: string, baseDir: string) =>
    request<GitHubCloneResult>('/api/github/clone', {
      method: 'POST',
      body: JSON.stringify({ repoSlug, baseDir }),
    }),

  listProjects: () => request<{ projects: ProjectDto[] }>('/api/projects'),
  createProject: (input: CreateProjectInput) =>
    request<ProjectDto>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateProject: (id: string, input: UpdateProjectInput) =>
    request<ProjectDto>(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}`, {
      method: 'DELETE',
    }),

  addTarget: (projectId: string, input: CreateTargetInput) =>
    request<ProjectTargetDto>(`/api/projects/${projectId}/targets`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  removeTarget: (projectId: string, targetId: string) =>
    request<{ ok: boolean }>(`/api/projects/${projectId}/targets/${targetId}`, {
      method: 'DELETE',
    }),

  listThreads: (projectId: string) =>
    request<{ threads: ThreadDto[] }>(`/api/projects/${projectId}/threads`),
  createThread: (projectId: string, input: CreateThreadInput) =>
    request<ThreadDto>(`/api/projects/${projectId}/threads`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getThreadEvents: (threadId: string) =>
    request<{ events: ThreadEventDto[] }>(`/api/threads/${threadId}/events`),
  steerThread: (threadId: string, input: SteerThreadInput) =>
    request<ThreadDto>(`/api/threads/${threadId}/steer`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  abortThread: (threadId: string) =>
    request<{ ok: boolean; aborted: boolean }>(`/api/threads/${threadId}/abort`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  deleteThread: (threadId: string) =>
    request<{ ok: boolean }>(`/api/threads/${threadId}`, {
      method: 'DELETE',
    }),
};
