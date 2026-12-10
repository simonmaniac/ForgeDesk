import type {
  AttachmentDto,
  CloneProjectInput,
  CoordinatorEventDto,
  CoordinatorMessageInput,
  CoordinatorSessionDto,
  CreateProjectInput,
  CreateTargetInput,
  CreateThreadInput,
  DecisionCardDto,
  ModelDefinition,
  ProjectContextFilesDto,
  ProjectDto,
  ProjectTargetDto,
  ResolveDecisionInput,
  SettingsStatusDto,
  SteerThreadInput,
  TestKeyResultDto,
  ThreadDto,
  ThreadEventDto,
  UpdateProjectInput,
  UpdateSettingsInput,
  UpdateThreadInput,
  UploadAttachmentInput,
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
  owner: string;
  ownerType: 'User' | 'Organization';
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
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    ...init,
    headers: {
      ...headers,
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

export interface UsageLogRow {
  id: string;
  projectId: string;
  projectName: string;
  threadId: string | null;
  threadTitle: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  numTurns: number;
  createdAt: string;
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
  getUsageLogs: () => request<{ logs: UsageLogRow[] }>('/api/usage/logs'),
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
  cloneProject: (id: string, input?: Partial<CloneProjectInput>) =>
    request<ProjectDto>(`/api/projects/${id}/clone`, {
      method: 'POST',
      body: JSON.stringify(input ?? {}),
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
  updateThread: (threadId: string, input: UpdateThreadInput) =>
    request<ThreadDto>(`/api/threads/${threadId}`, {
      method: 'PATCH',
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

  // Attachments (Screenshots & Files)
  uploadAttachment: (projectId: string, input: UploadAttachmentInput) =>
    request<AttachmentDto>(`/api/projects/${projectId}/attachments`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // Coordinator
  getCoordinator: (projectId: string) =>
    request<{ session: CoordinatorSessionDto; events: CoordinatorEventDto[] }>(
      `/api/projects/${projectId}/coordinator`,
    ),
  sendCoordinatorMessage: (projectId: string, input: CoordinatorMessageInput) =>
    request<CoordinatorSessionDto>(`/api/projects/${projectId}/coordinator/message`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  abortCoordinator: (projectId: string) =>
    request<{ ok: boolean; aborted: boolean }>(`/api/projects/${projectId}/coordinator/abort`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  resetCoordinator: (projectId: string) =>
    request<CoordinatorSessionDto>(`/api/projects/${projectId}/coordinator/reset`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  // Decision Cards
  listPendingDecisions: () => request<{ decisions: DecisionCardDto[] }>('/api/decisions/pending'),
  listProjectDecisions: (projectId: string) =>
    request<{ decisions: DecisionCardDto[] }>(`/api/projects/${projectId}/decisions`),
  resolveDecision: (cardId: string, input: ResolveDecisionInput) =>
    request<DecisionCardDto>(`/api/decisions/${cardId}/resolve`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  dismissDecision: (cardId: string) =>
    request<DecisionCardDto>(`/api/decisions/${cardId}/dismiss`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  // Project Context Files (INSTRUCTIONS.md & MEMORY.md)
  getContextFiles: (projectId: string) =>
    request<ProjectContextFilesDto>(`/api/projects/${projectId}/context`),
  saveInstructions: (projectId: string, content: string) =>
    request<ProjectContextFilesDto>(`/api/projects/${projectId}/context/instructions`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  saveMemory: (projectId: string, content: string) =>
    request<ProjectContextFilesDto>(`/api/projects/${projectId}/context/memory`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
};
