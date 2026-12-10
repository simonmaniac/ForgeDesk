import { z } from 'zod';
import {
  DEFAULT_CLAUDE_MODEL,
  ENGINE_IDS,
  PERMISSION_PROFILES,
  TARGET_KINDS,
  THREAD_STATUSES,
  WORKSPACE_MODES,
  type EngineId,
  type PermissionProfile,
  type TargetKind,
  type ThreadStatus,
  type WorkspaceMode,
} from './models.js';

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'Projektname darf nicht leer sein').max(120),
  description: z.string().trim().max(500).optional().default(''),
  icon: z.string().trim().max(16).optional().default('folder'),
  pinned: z.boolean().optional().default(false),
  defaultEngine: z.enum(ENGINE_IDS).optional().default('claude'),
  defaultModel: z.string().trim().min(1).optional().default(DEFAULT_CLAUDE_MODEL),
  permissionProfile: z.enum(PERMISSION_PROFILES).optional().default('confirm_destructive'),
});

export const updateProjectSchema = createProjectSchema.partial();

export const createTargetSchema = z.object({
  label: z.string().trim().min(1, 'Bezeichnung darf nicht leer sein').max(120),
  kind: z.enum(TARGET_KINDS).default('local_folder'),
  path: z.string().trim().min(1, 'Pfad darf nicht leer sein'),
  repoSlug: z.string().trim().max(200).optional().nullable(),
  isDefault: z.boolean().optional().default(false),
});

export const createThreadSchema = z.object({
  title: z.string().trim().min(1, 'Titel darf nicht leer sein').max(200),
  prompt: z.string().trim().min(1, 'Prompt darf nicht leer sein'),
  targetId: z.string().trim().optional().nullable(),
  workspaceMode: z.enum(WORKSPACE_MODES).optional().default('direct_folder'),
  engine: z.enum(ENGINE_IDS).optional(),
  model: z.string().trim().min(1).optional(),
});

export const steerThreadSchema = z.object({
  prompt: z.string().trim().min(1, 'Nachricht darf nicht leer sein'),
  model: z.string().trim().min(1).optional(),
});

export const updateSettingsSchema = z.object({
  anthropicApiKey: z.string().trim().optional(),
  clearAnthropicApiKey: z.boolean().optional(),
  monthlyBudgetUsd: z.number().min(1).max(100_000).optional(),
  defaultModel: z.string().trim().min(1).optional(),
  defaultPermissionProfile: z.enum(PERMISSION_PROFILES).optional(),
});

export const validatePathSchema = z.object({
  path: z.string().trim().min(1),
});

export const testKeySchema = z.object({
  apiKey: z.string().trim().optional(),
});

export interface TestKeyResultDto {
  ok: boolean;
  message: string;
  modelCount: number;
  models: import('./models.js').ModelDefinition[];
}

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type CreateTargetInput = z.infer<typeof createTargetSchema>;
export type CreateThreadInput = z.infer<typeof createThreadSchema>;
export type SteerThreadInput = z.infer<typeof steerThreadSchema>;
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

export interface ProjectTargetDto {
  id: string;
  projectId: string;
  label: string;
  kind: TargetKind;
  path: string;
  repoSlug: string | null;
  isDefault: boolean;
  exists?: boolean;
  isGitRepo?: boolean;
  createdAt: string;
}

export interface ProjectDto {
  id: string;
  name: string;
  description: string;
  icon: string;
  pinned: boolean;
  defaultEngine: EngineId;
  defaultModel: string;
  permissionProfile: PermissionProfile;
  createdAt: string;
  updatedAt: string;
  targets: ProjectTargetDto[];
  stats: {
    totalThreads: number;
    runningThreads: number;
    waitingThreads: number;
    totalCostUsd: number;
  };
}

export interface ThreadDto {
  id: string;
  projectId: string;
  targetId: string | null;
  title: string;
  status: ThreadStatus;
  workspaceMode: WorkspaceMode;
  workingDirectory: string | null;
  engine: EngineId;
  model: string;
  externalSessionId: string | null;
  branchName: string | null;
  worktreePath: string | null;
  prUrl: string | null;
  prNumber: number | null;
  totalCostUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export const THREAD_EVENT_TYPES = [
  'user_message',
  'assistant_message',
  'thinking',
  'tool_use',
  'tool_result',
  'status',
  'result',
  'error',
] as const;
export type ThreadEventType = (typeof THREAD_EVENT_TYPES)[number];

export interface ThreadEventDto {
  id: string;
  threadId: string;
  seq: number;
  type: ThreadEventType;
  title: string | null;
  content: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface UsageSummaryDto {
  monthKey: string;
  monthlyBudgetUsd: number;
  monthlySpentUsd: number;
  monthlyRemainingUsd: number;
  monthlyPercentUsed: number;
  monthlyInputTokens: number;
  monthlyOutputTokens: number;
  monthlyCacheReadTokens: number;
  monthlyCacheWriteTokens: number;
  cacheHitRate: number;
  byProject: Array<{
    projectId: string;
    projectName: string;
    spentUsd: number;
  }>;
}

export interface SettingsStatusDto {
  anthropicKeyConfigured: boolean;
  anthropicKeySource: 'store' | 'env' | 'none';
  anthropicKeyMasked: string | null;
  monthlyBudgetUsd: number;
  defaultModel: string;
  defaultPermissionProfile: PermissionProfile;
  dataDir: string;
  platform: string;
}

export type { ThreadStatus };
export { THREAD_STATUSES };
