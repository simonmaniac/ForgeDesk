import { z } from 'zod';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_EFFORT,
  EFFORT_LEVELS,
  ENGINE_IDS,
  PERMISSION_PROFILES,
  RESPONSE_STYLES,
  TARGET_KINDS,
  THREAD_STATUSES,
  WORKSPACE_MODES,
  type EffortLevel,
  type EngineId,
  type ModelDefinition,
  type PermissionProfile,
  type ResponseStyle,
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
  defaultEffort: z.enum(EFFORT_LEVELS).optional().default(DEFAULT_EFFORT),
  permissionProfile: z.enum(PERMISSION_PROFILES).optional().default('confirm_destructive'),
});

export const updateProjectSchema = createProjectSchema.partial();

export const cloneProjectSchema = z.object({
  name: z.string().trim().min(1, 'Projektname darf nicht leer sein').max(120).optional(),
  includeInstructions: z.boolean().optional().default(true),
  includeMemory: z.boolean().optional().default(true),
});

export const createTargetSchema = z.object({
  label: z.string().trim().min(1, 'Bezeichnung darf nicht leer sein').max(120),
  kind: z.enum(TARGET_KINDS).default('local_folder'),
  path: z.string().trim().min(1, 'Pfad darf nicht leer sein'),
  repoSlug: z.string().trim().max(200).optional().nullable(),
  isDefault: z.boolean().optional().default(false),
});

export const attachmentSchema = z.object({
  id: z.string().trim().min(1),
  projectId: z.string().trim().min(1),
  storedName: z.string().trim().min(1),
  fileName: z.string().trim().min(1).max(260),
  mimeType: z.string().trim().min(1).max(160),
  size: z.number().int().min(0),
  localPath: z.string().trim().min(1),
  previewUrl: z.string().trim().min(1),
  isImage: z.boolean(),
});

export const uploadAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(260),
  mimeType: z.string().trim().min(1).max(160).optional().default('application/octet-stream'),
  base64Data: z.string().min(1),
});

export const createThreadSchema = z.object({
  title: z.string().trim().min(1, 'Titel darf nicht leer sein').max(200),
  prompt: z.string().trim().min(1, 'Prompt darf nicht leer sein'),
  targetId: z.string().trim().optional().nullable(),
  workspaceMode: z.enum(WORKSPACE_MODES).optional().default('direct_folder'),
  permissionProfile: z.enum(PERMISSION_PROFILES).optional(),
  engine: z.enum(ENGINE_IDS).optional(),
  model: z.string().trim().min(1).optional(),
  effort: z.enum(EFFORT_LEVELS).optional(),
  attachments: z.array(attachmentSchema).max(10).optional(),
});

export const steerThreadSchema = z.object({
  prompt: z.string().trim().min(1, 'Nachricht darf nicht leer sein'),
  model: z.string().trim().min(1).optional(),
  effort: z.enum(EFFORT_LEVELS).optional(),
  attachments: z.array(attachmentSchema).max(10).optional(),
});

export const updateThreadSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  status: z.enum(THREAD_STATUSES).optional(),
  statusSummary: z.string().trim().max(260).nullable().optional(),
});

export const coordinatorMessageSchema = z.object({
  prompt: z.string().trim().min(1, 'Nachricht darf nicht leer sein'),
  model: z.string().trim().min(1).optional(),
  effort: z.enum(EFFORT_LEVELS).optional(),
  attachments: z.array(attachmentSchema).max(10).optional(),
});

export const decisionOptionSchema = z.object({
  key: z.string().trim().min(1).max(16),
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).optional(),
  recommended: z.boolean().optional(),
});

export const resolveDecisionSchema = z.object({
  selectedKey: z.string().trim().optional(),
  freeText: z.string().trim().optional(),
});

export const updateContextFileSchema = z.object({
  content: z.string(),
});

export const updateSettingsSchema = z.object({
  anthropicApiKey: z.string().trim().optional(),
  clearAnthropicApiKey: z.boolean().optional(),
  monthlyBudgetUsd: z.number().min(1).max(100_000).optional(),
  defaultModel: z.string().trim().min(1).optional(),
  defaultEffort: z.enum(EFFORT_LEVELS).optional(),
  defaultPermissionProfile: z.enum(PERMISSION_PROFILES).optional(),
  responseStyle: z.enum(RESPONSE_STYLES).optional(),
  coordinatorMaxBudgetUsd: z.number().min(0).max(100).optional(),
  workerMaxBudgetUsd: z.number().min(0).max(100).optional(),
  coordinatorMaxTurns: z.number().int().min(0).max(100).optional(),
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
  models: ModelDefinition[];
}

export type AttachmentDto = z.infer<typeof attachmentSchema>;
export type UploadAttachmentInput = z.infer<typeof uploadAttachmentSchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type CloneProjectInput = z.infer<typeof cloneProjectSchema>;
export type CreateTargetInput = z.infer<typeof createTargetSchema>;
export type CreateThreadInput = z.infer<typeof createThreadSchema>;
export type SteerThreadInput = z.infer<typeof steerThreadSchema>;
export type UpdateThreadInput = z.infer<typeof updateThreadSchema>;
export type CoordinatorMessageInput = z.infer<typeof coordinatorMessageSchema>;
export type ResolveDecisionInput = z.infer<typeof resolveDecisionSchema>;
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
  defaultEffort: EffortLevel;
  permissionProfile: PermissionProfile;
  createdAt: string;
  updatedAt: string;
  targets: ProjectTargetDto[];
  stats: {
    totalThreads: number;
    runningThreads: number;
    waitingThreads: number;
    pendingDecisions: number;
    totalCostUsd: number;
  };
}

export interface ThreadDto {
  id: string;
  projectId: string;
  targetId: string | null;
  title: string;
  status: ThreadStatus;
  statusSummary: string | null;
  workspaceMode: WorkspaceMode;
  workingDirectory: string | null;
  engine: EngineId;
  model: string;
  effort: EffortLevel;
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

export interface CoordinatorSessionDto {
  id: string;
  projectId: string;
  status: 'idle' | 'running' | 'failed';
  model: string;
  effort: EffortLevel;
  externalSessionId: string | null;
  totalCostUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CoordinatorEventDto {
  id: string;
  projectId: string;
  seq: number;
  type: ThreadEventType;
  title: string | null;
  content: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface DecisionOptionDto {
  key: string;
  label: string;
  description?: string;
  recommended?: boolean;
}

export interface DecisionCardDto {
  id: string;
  projectId: string;
  threadId: string | null;
  title: string;
  summary: string;
  options: DecisionOptionDto[];
  allowFreeText: boolean;
  status: 'pending' | 'resolved' | 'dismissed';
  selectedKey: string | null;
  freeTextAnswer: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ProjectContextFilesDto {
  instructions: string;
  memory: string;
  instructionsPath: string;
  memoryPath: string;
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
  defaultEffort: EffortLevel;
  defaultPermissionProfile: PermissionProfile;
  responseStyle: ResponseStyle;
  coordinatorMaxBudgetUsd: number;
  workerMaxBudgetUsd: number;
  coordinatorMaxTurns: number;
  dataDir: string;
  platform: string;
}

export type { ThreadStatus };
export { THREAD_STATUSES };
