import type {
  AttachmentDto,
  EffortLevel,
  EngineId,
  PermissionProfile,
  ThreadEventType,
} from '@forgedesk/shared';

export interface EngineTurnRequest {
  threadId: string;
  prompt: string;
  attachments?: AttachmentDto[];
  model: string;
  effort?: EffortLevel;
  workingDirectory: string;
  additionalDirectories?: string[];
  permissionProfile: PermissionProfile;
  resumeSessionId?: string | null;
  systemContext?: string;
  mcpServers?: Record<string, unknown>;
  allowedTools?: string[];
  disallowedTools?: string[];
  maxTurns?: number;
  maxBudgetUsd?: number;
  abortSignal?: AbortSignal;
}

export interface EngineEventPayload {
  type: ThreadEventType;
  title?: string | null;
  content: string;
  metadata?: Record<string, unknown> | null;
}

export interface EngineTurnCallbacks {
  onSessionId?: (sessionId: string) => void;
  onDelta?: (delta: string, streamKind: 'assistant' | 'thinking') => void;
  onEvent?: (event: EngineEventPayload) => void;
}

export interface EngineUsageSnapshot {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  /**
   * True when the engine reports cumulative session totals (e.g., Claude Agent SDK `total_cost_usd` & `modelUsage`),
   * false when the values represent only the current turn.
   */
  isCumulative: boolean;
}

export interface EngineTurnResult {
  sessionId: string | null;
  finalText: string;
  usage: EngineUsageSnapshot;
  durationMs: number;
  numTurns: number;
  isError: boolean;
  errorMessage?: string;
  aborted?: boolean;
}

export interface AgentEngineAdapter {
  readonly id: EngineId;
  readonly displayName: string;
  runTurn(request: EngineTurnRequest, callbacks: EngineTurnCallbacks): Promise<EngineTurnResult>;
}
