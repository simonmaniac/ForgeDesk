export const ENGINE_IDS = ['claude'] as const;
export type EngineId = (typeof ENGINE_IDS)[number];

export const EFFORT_LEVELS = ['low', 'medium', 'high'] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];
export const DEFAULT_EFFORT: EffortLevel = 'medium';

export const RESPONSE_STYLES = ['compact', 'normal', 'detailed'] as const;
export type ResponseStyle = (typeof RESPONSE_STYLES)[number];
export const DEFAULT_RESPONSE_STYLE: ResponseStyle = 'compact';

export const DEFAULT_COORDINATOR_MAX_BUDGET_USD = 1.5;
export const DEFAULT_WORKER_MAX_BUDGET_USD = 5.0;
export const DEFAULT_COORDINATOR_MAX_TURNS = 8;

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
  source?: 'live' | 'fallback';
  lifecycle?: 'active' | 'deprecated' | 'retired';
  createdAt?: string;
  /** USD per 1M tokens (estimated fallback when SDK doesn't return costUSD) */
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
    id: 'sonnet',
    label: 'Claude Sonnet (Aktuellster Alias)',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Verwendet automatisch das aktuellste Sonnet-Modell im Claude Agent SDK',
    source: 'fallback',
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75,
  },
  {
    id: 'opus',
    label: 'Claude Opus (Aktuellster Alias)',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Verwendet automatisch das aktuellste Opus-Modell für maximale Tiefe',
    source: 'fallback',
    inputPerMillion: 5.0,
    outputPerMillion: 25.0,
    cacheReadPerMillion: 0.5,
    cacheWritePerMillion: 6.25,
  },
  {
    id: 'haiku',
    label: 'Claude Haiku (Aktuellster Alias)',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Verwendet automatisch das aktuellste Haiku-Modell für schnelle, günstige Aufgaben',
    source: 'fallback',
    inputPerMillion: 1.0,
    outputPerMillion: 5.0,
    cacheReadPerMillion: 0.1,
    cacheWritePerMillion: 1.25,
  },
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Sonnet 5.5 · Starke Coding-Performance',
    source: 'fallback',
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75,
  },
  {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Opus 5.5 · Maximale Tiefe für Architektur & komplexe Refactors',
    source: 'fallback',
    inputPerMillion: 4.0,
    outputPerMillion: 20.0,
    cacheReadPerMillion: 0.2,
    cacheWritePerMillion: 5.0,
  },
  {
    id: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Haiku 5.5 · Schnell & sparsam',
    source: 'fallback',
    inputPerMillion: 1.0,
    outputPerMillion: 5.0,
    cacheReadPerMillion: 0.1,
    cacheWritePerMillion: 1.25,
  },
  {
    id: 'claude-opus-4-8',
    label: 'Claude Opus 4.8',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Opus 4.8',
    source: 'fallback',
    inputPerMillion: 5.0,
    outputPerMillion: 25.0,
    cacheReadPerMillion: 0.5,
    cacheWritePerMillion: 6.25,
  },
  {
    id: 'claude-sonnet-4-6',
    label: 'Claude Sonnet 4.6',
    provider: 'anthropic',
    engine: 'claude',
    description: 'Sonnet 4.6',
    source: 'fallback',
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75,
  },
];

export const DEFAULT_CLAUDE_MODEL = 'sonnet';

export function inferPricingForModelId(modelId: string): Pick<
  ModelDefinition,
  'inputPerMillion' | 'outputPerMillion' | 'cacheReadPerMillion' | 'cacheWritePerMillion'
> {
  const lower = modelId.toLowerCase();
  if (lower.includes('opus-5')) {
    return {
      inputPerMillion: 4.0,
      outputPerMillion: 20.0,
      cacheReadPerMillion: 0.2,
      cacheWritePerMillion: 5.0,
    };
  }
  if (lower.includes('opus')) {
    return {
      inputPerMillion: 5.0,
      outputPerMillion: 25.0,
      cacheReadPerMillion: 0.5,
      cacheWritePerMillion: 6.25,
    };
  }
  if (lower.includes('haiku')) {
    return {
      inputPerMillion: 1.0,
      outputPerMillion: 5.0,
      cacheReadPerMillion: 0.1,
      cacheWritePerMillion: 1.25,
    };
  }
  return {
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheReadPerMillion: 0.3,
    cacheWritePerMillion: 3.75,
  };
}

export function findModelDefinition(modelId: string): ModelDefinition {
  const exact = CLAUDE_MODELS.find((m) => m.id === modelId);
  if (exact) return exact;

  const pricing = inferPricingForModelId(modelId);
  return {
    id: modelId,
    label: modelId,
    provider: 'anthropic',
    engine: 'claude',
    description: 'Anthropic Claude Modell',
    ...pricing,
  };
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
