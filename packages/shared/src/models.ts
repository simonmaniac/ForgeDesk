export const ENGINE_IDS = ['claude'] as const;
export type EngineId = (typeof ENGINE_IDS)[number];

export const PERMISSION_PROFILES = [
  'read_only',
  'safe_auto',
  'confirm_destructive',
  'full_auto',
] as const;
export type PermissionProfile = (typeof PERMISSION_PROFILES)[number];

export const TARGET_KINDS = [
  'local_folder',
  'git_repo',
  'infra_context',
  'mcp_server',
] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

export const WORKSPACE_MODES = [
  'direct_folder',
  'git_worktree',
  'infra_shell',
] as const;
export type WorkspaceMode = (typeof WORKSPACE_MODES)[number];

export const THREAD_STATUSES = [
  'queued',
  'running',
  'waiting_for_user',
  'idle',
  'completed',
  'archived',
  'failed',
] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

export interface ModelDefinition {
  id: string;
  label: string;
  provider: 'anthropic';
  engine: EngineId;
  description: string;
  /** USD per 1M tokens */
  inputPerMillion: number;
  /** USD per 1M tokens */
  outputPerMillion: number;
  /** USD per 1M tokens */
  cacheReadPerMillion: number;
  /** USD per 1M tokens */
  cacheWritePerMillion: number;
}

export const CLAUDE_MODELS: ModelDefinition[] = [
  {
    id: 'claude-sonnet-4-6',
    label: 'Claude Sonnet 4.6',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Schnell & stark für alltägliche Coding- und Repo-Aufgaben',
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75,
  },
  {
    id: 'claude-opus-4-6',
    label: 'Claude Opus 4.6',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Maximale Tiefe für Architektur, komplexe Refactors & Debugging',
    inputPerMillion: 5.0,
    outputPerMillion: 25.0,
    cacheReadPerMillion: 0.5,
    cacheWritePerMillion: 6.25,
  },
  {
    id: 'claude-haiku-4-5-20251001',
    label: 'Claude Haiku 4.5',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Sehr schnell & günstig für Recherche, Checks & kleine Edits',
    inputPerMillion: 1.0,
    outputPerMillion: 5.0,
    cacheReadPerMillion: 0.1,
    cacheWritePerMillion: 1.25,
  },
  {
    id: 'claude-sonnet-4-5-20250929',
    label: 'Claude Sonnet 4.5',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Bewährtes Sonnet-Modell der 4.5-Generation',
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75,
  },
];

export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-4-6';

export function findModelDefinition(modelId: string): ModelDefinition {
  const exact = CLAUDE_MODELS.find((m) => m.id === modelId);
  if (exact) return exact;

  const lower = modelId.toLowerCase();
  if (lower.includes('opus')) {
    return CLAUDE_MODELS.find((m) => m.id === 'claude-opus-4-6')!;
  }
  if (lower.includes('haiku')) {
    return CLAUDE_MODELS.find((m) => m.id === 'claude-haiku-4-5-20251001')!;
  }
  return CLAUDE_MODELS[0]!;
}

export function calculateTokenCostUsd(
  modelId: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  },
): number {
  const model = findModelDefinition(modelId);
  const input = (usage.inputTokens / 1_000_000) * model.inputPerMillion;
  const output = (usage.outputTokens / 1_000_000) * model.outputPerMillion;
  const cacheRead = ((usage.cacheReadTokens ?? 0) / 1_000_000) * model.cacheReadPerMillion;
  const cacheWrite = ((usage.cacheWriteTokens ?? 0) / 1_000_000) * model.cacheWritePerMillion;
  return Number((input + output + cacheRead + cacheWrite).toFixed(6));
}
