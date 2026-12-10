import fs from 'node:fs';
import {
  query,
  type CanUseTool,
  type Options,
  type SDKMessage,
  type SDKResultMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { calculateTokenCostUsd, type AttachmentDto } from '@forgedesk/shared';
import type { LocalKeyStore } from '../security/keystore.js';
import { evaluateToolPermission } from '../security/permission-gate.js';
import type {
  AgentEngineAdapter,
  EngineTurnCallbacks,
  EngineTurnRequest,
  EngineTurnResult,
  EngineUsageSnapshot,
} from './types.js';

const MAX_TOOL_OUTPUT_CHARS = 24_000;
const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function buildSdkPrompt(
  prompt: string,
  attachments: AttachmentDto[] | undefined,
  sessionId: string | null,
): string | AsyncIterable<SDKUserMessage> {
  if (!attachments || attachments.length === 0) {
    return prompt;
  }

  const attachmentNotes = attachments
    .map(
      (a) =>
        `- ${a.fileName} (${a.mimeType}, ${(a.size / 1024).toFixed(1)} KB) -> lokaler Pfad: ${a.localPath}`,
    )
    .join('\n');

  const enrichedText = `${prompt}\n\n[Angehängte Dateien – direkt lokal lesbar mit Read]:\n${attachmentNotes}`;

  const imageBlocks: Array<{
    type: 'image';
    source: {
      type: 'base64';
      media_type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      data: string;
    };
  }> = [];

  for (const att of attachments) {
    const normalizedMime = att.mimeType === 'image/jpg' ? 'image/jpeg' : att.mimeType;
    if (
      att.isImage &&
      ALLOWED_INLINE_IMAGE_MIMES.has(normalizedMime) &&
      att.size <= MAX_INLINE_IMAGE_BYTES &&
      fs.existsSync(att.localPath)
    ) {
      try {
        const data = fs.readFileSync(att.localPath).toString('base64');
        imageBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: normalizedMime as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif',
            data,
          },
        });
      } catch {
        // Fallback to local path reference in enrichedText
      }
    }
  }

  if (imageBlocks.length === 0) {
    return enrichedText;
  }

  async function* singleMultimodalMessage(): AsyncGenerator<SDKUserMessage, void, unknown> {
    yield {
      type: 'user',
      session_id: sessionId ?? '',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [...imageBlocks, { type: 'text', text: enrichedText }],
      },
    };
  }

  return singleMultimodalMessage();
}

function truncateOutput(text: string): string {
  if (text.length <= MAX_TOOL_OUTPUT_CHARS) {
    return text;
  }
  const kept = text.slice(0, MAX_TOOL_OUTPUT_CHARS);
  return `${kept}\n\n… [Ausgabe gekürzt: ${text.length.toLocaleString('de-DE')} Zeichen gesamt]`;
}

function formatToolResultContent(content: unknown): string {
  if (typeof content === 'string') {
    return truncateOutput(content);
  }
  if (Array.isArray(content)) {
    const parts = content.map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string') {
        return item.text;
      }
      return JSON.stringify(item, null, 2);
    });
    return truncateOutput(parts.join('\n'));
  }
  if (content === null || content === undefined) {
    return '';
  }
  return truncateOutput(JSON.stringify(content, null, 2));
}

function extractUsageFromResult(result: SDKResultMessage, fallbackModel: string): EngineUsageSnapshot {
  const modelUsageEntries = Object.values(result.modelUsage ?? {});

  if (modelUsageEntries.length > 0) {
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let summedModelCost = 0;

    for (const entry of modelUsageEntries) {
      inputTokens += entry.inputTokens ?? 0;
      outputTokens += entry.outputTokens ?? 0;
      cacheReadTokens += entry.cacheReadInputTokens ?? 0;
      cacheWriteTokens += entry.cacheCreationInputTokens ?? 0;
      summedModelCost += entry.costUSD ?? 0;
    }

    const costUsd =
      typeof result.total_cost_usd === 'number' && result.total_cost_usd > 0
        ? result.total_cost_usd
        : summedModelCost > 0
          ? summedModelCost
          : calculateTokenCostUsd(fallbackModel, {
              inputTokens,
              outputTokens,
              cacheReadTokens,
              cacheWriteTokens,
            });

    return {
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      costUsd,
      isCumulative: true,
    };
  }

  const rawUsage = result.usage as
    | {
        input_tokens?: number;
        output_tokens?: number;
        cache_read_input_tokens?: number | null;
        cache_creation_input_tokens?: number | null;
      }
    | undefined;

  const inputTokens = rawUsage?.input_tokens ?? 0;
  const outputTokens = rawUsage?.output_tokens ?? 0;
  const cacheReadTokens = rawUsage?.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = rawUsage?.cache_creation_input_tokens ?? 0;
  const hasCumulativeCost = typeof result.total_cost_usd === 'number' && result.total_cost_usd > 0;

  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    costUsd: hasCumulativeCost
      ? result.total_cost_usd
      : calculateTokenCostUsd(fallbackModel, {
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheWriteTokens,
        }),
    isCumulative: hasCumulativeCost,
  };
}

export class ClaudeAgentAdapter implements AgentEngineAdapter {
  readonly id = 'claude' as const;
  readonly displayName = 'Claude Agent SDK (Anthropic API)';

  constructor(private readonly keyStore: LocalKeyStore) {}

  async runTurn(
    request: EngineTurnRequest,
    callbacks: EngineTurnCallbacks,
  ): Promise<EngineTurnResult> {
    const startedAt = Date.now();
    const keyInfo = this.keyStore.resolveAnthropicApiKey();

    if (!keyInfo.value) {
      throw new Error(
        'Kein ANTHROPIC_API_KEY konfiguriert. Bitte hinterlege deinen API-Key in den ForgeDesk-Einstellungen (Zahnrad unten links) oder als Umgebungsvariable ANTHROPIC_API_KEY.',
      );
    }

    const abortController = new AbortController();
    const onExternalAbort = () => abortController.abort();
    if (request.abortSignal) {
      if (request.abortSignal.aborted) {
        abortController.abort();
      } else {
        request.abortSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const env: Record<string, string | undefined> = {
      ...process.env,
      ANTHROPIC_API_KEY: keyInfo.value,
      CLAUDE_AGENT_SDK_CLIENT_APP: 'forgedesk/0.1.0',
    };
    delete env.CLAUDECODE;

    const canUseTool: CanUseTool = async (toolName, input, toolOptions) => {
      // Always allow ForgeDesk's own in-process SDK MCP tools (Coordinator orchestration)
      if (toolOptions.mcpServer?.source === 'sdk' || toolName.startsWith('mcp__forgedesk__')) {
        return {
          behavior: 'allow',
          updatedInput: input,
        };
      }

      const decision = evaluateToolPermission(request.permissionProfile, toolName, input);
      if (decision.allowed) {
        return {
          behavior: 'allow',
          updatedInput: input,
        };
      }
      callbacks.onEvent?.({
        type: 'status',
        title: `Permission-Gate blockiert ${toolName}`,
        content:
          decision.reason ??
          `Tool ${toolName} wurde durch Profil ${request.permissionProfile} blockiert.`,
        metadata: {
          toolName,
          permissionProfile: request.permissionProfile,
          blocked: true,
        },
      });
      return {
        behavior: 'deny',
        message:
          decision.reason ??
          `Aktion durch ForgeDesk-Profil "${request.permissionProfile}" blockiert.`,
      };
    };

    const options: Options = {
      cwd: request.workingDirectory,
      model: request.model,
      effort: request.effort,
      env,
      abortController,
      includePartialMessages: true,
      persistSession: true,
      additionalDirectories:
        request.additionalDirectories && request.additionalDirectories.length > 0
          ? request.additionalDirectories
          : undefined,
      resume: request.resumeSessionId || undefined,
      mcpServers: request.mcpServers as Options['mcpServers'],
      allowedTools: request.allowedTools,
      disallowedTools: request.disallowedTools,
      maxTurns: request.maxTurns && request.maxTurns > 0 ? request.maxTurns : undefined,
      maxBudgetUsd:
        request.maxBudgetUsd && request.maxBudgetUsd > 0 ? request.maxBudgetUsd : undefined,
      permissionMode:
        request.permissionProfile === 'full_auto'
          ? 'bypassPermissions'
          : request.permissionProfile === 'read_only'
            ? 'default'
            : 'acceptEdits',
      allowDangerouslySkipPermissions:
        request.permissionProfile === 'full_auto' ? true : undefined,
      canUseTool: request.permissionProfile === 'full_auto' ? undefined : canUseTool,
    };

    if (request.systemContext?.trim()) {
      options.systemPrompt = {
        type: 'preset',
        preset: 'claude_code',
        append: request.systemContext.trim(),
      };
    }

    const stderrChunks: string[] = [];
    options.stderr = (chunk: string) => {
      stderrChunks.push(chunk);
    };

    let sessionId: string | null = request.resumeSessionId ?? null;
    let finalText = '';
    let resultMessage: SDKResultMessage | null = null;
    const seenToolUseIds = new Set<string>();

    const sdkPrompt = buildSdkPrompt(request.prompt, request.attachments, sessionId);

    const sdkQuery = query({
      prompt: sdkPrompt,
      options,
    });

    const onAbortClose = () => {
      try {
        sdkQuery.close();
      } catch {
        // Ignore cleanup errors during abort
      }
    };
    abortController.signal.addEventListener('abort', onAbortClose, { once: true });

    try {
      for await (const message of sdkQuery) {
        this.handleSdkMessage(message, {
          seenToolUseIds,
          onSessionId: (id) => {
            sessionId = id;
            callbacks.onSessionId?.(id);
          },
          onAssistantText: (text) => {
            if (text.trim()) {
              finalText = text;
            }
          },
          onResult: (res) => {
            resultMessage = res;
          },
          callbacks,
        });
      }
    } catch (err) {
      if (abortController.signal.aborted) {
        return {
          sessionId,
          finalText,
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            costUsd: 0,
            isCumulative: false,
          },
          durationMs: Date.now() - startedAt,
          numTurns: 0,
          isError: false,
          aborted: true,
        };
      }

      const stderrDetail = stderrChunks.join('').trim();
      const baseMessage = err instanceof Error ? err.message : String(err);
      throw new Error(stderrDetail ? `${baseMessage}\n${stderrDetail}` : baseMessage);
    } finally {
      abortController.signal.removeEventListener('abort', onAbortClose);
      request.abortSignal?.removeEventListener('abort', onExternalAbort);
    }

    if (abortController.signal.aborted) {
      return {
        sessionId,
        finalText,
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0,
          isCumulative: false,
        },
        durationMs: Date.now() - startedAt,
        numTurns: 0,
        isError: false,
        aborted: true,
      };
    }

    if (resultMessage) {
      const res = resultMessage as SDKResultMessage;
      const usage = extractUsageFromResult(res, request.model);
      const isError = res.is_error || res.subtype !== 'success';
      const errorMessage =
        res.subtype === 'success'
          ? res.is_error
            ? res.result || 'Anthropic API meldete einen Fehler.'
            : undefined
          : res.subtype === 'error_max_budget_usd'
            ? `Kosten-Schutzlimit (\$${request.maxBudgetUsd?.toFixed(2) ?? '?'}) für diese Anfrage erreicht – Ausführung sicher gestoppt. Du kannst das Limit in den Einstellungen (Zahnrad unten links) anpassen oder die Aufgabe in einen Worker-Thread auslagern.`
            : res.subtype === 'error_max_turns'
              ? `Runden-Schutzlimit (${request.maxTurns ?? '?'} Tool-Runden) erreicht – Ausführung sicher gestoppt. Starte für größere Analysen oder Aufgaben am besten einen Worker-Thread oder erhöhe das Limit in den Einstellungen.`
              : res.errors?.join('\n') || `Ausführung beendet mit Status: ${res.subtype}`;

      if (res.subtype === 'success' && res.result && !finalText) {
        finalText = res.result;
      }

      return {
        sessionId: res.session_id || sessionId,
        finalText,
        usage,
        durationMs: res.duration_ms ?? Date.now() - startedAt,
        numTurns: res.num_turns ?? 1,
        isError,
        errorMessage,
      };
    }

    return {
      sessionId,
      finalText,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 0,
        isCumulative: false,
      },
      durationMs: Date.now() - startedAt,
      numTurns: 1,
      isError: false,
    };
  }

  private handleSdkMessage(
    message: SDKMessage,
    ctx: {
      seenToolUseIds: Set<string>;
      onSessionId: (id: string) => void;
      onAssistantText: (text: string) => void;
      onResult: (res: SDKResultMessage) => void;
      callbacks: EngineTurnCallbacks;
    },
  ): void {
    if ('session_id' in message && typeof message.session_id === 'string' && message.session_id) {
      ctx.onSessionId(message.session_id);
    }

    switch (message.type) {
      case 'system': {
        if (message.subtype === 'init') {
          ctx.callbacks.onEvent?.({
            type: 'status',
            title: 'Session initialisiert',
            content: `Modell: ${message.model} · Arbeitsverzeichnis: ${message.cwd} · Modus: ${message.permissionMode}`,
            metadata: {
              model: message.model,
              cwd: message.cwd,
              permissionMode: message.permissionMode,
              claudeCodeVersion: message.claude_code_version,
              toolsCount: message.tools?.length ?? 0,
            },
          });
        } else if (message.subtype === 'permission_denied') {
          ctx.callbacks.onEvent?.({
            type: 'status',
            title: `Tool abgelehnt: ${message.tool_name}`,
            content: message.message || message.decision_reason || 'Berechtigung verweigert.',
            metadata: {
              toolName: message.tool_name,
              toolUseId: message.tool_use_id,
              blocked: true,
            },
          });
        }
        break;
      }

      case 'stream_event': {
        const event = message.event;
        if (event.type === 'content_block_delta') {
          if (event.delta.type === 'text_delta' && event.delta.text) {
            ctx.callbacks.onDelta?.(event.delta.text, 'assistant');
          } else if (event.delta.type === 'thinking_delta' && event.delta.thinking) {
            ctx.callbacks.onDelta?.(event.delta.thinking, 'thinking');
          }
        }
        break;
      }

      case 'assistant': {
        const content = message.message?.content;
        if (!Array.isArray(content)) break;

        for (const block of content) {
          if (!block || typeof block !== 'object') continue;
          if (block.type === 'thinking' && 'thinking' in block && typeof block.thinking === 'string') {
            if (block.thinking.trim()) {
              ctx.callbacks.onEvent?.({
                type: 'thinking',
                title: 'Gedankengang',
                content: block.thinking,
              });
            }
          } else if (block.type === 'text' && 'text' in block && typeof block.text === 'string') {
            if (block.text.trim()) {
              ctx.onAssistantText(block.text);
              ctx.callbacks.onEvent?.({
                type: 'assistant_message',
                title: null,
                content: block.text,
                metadata: {
                  model: message.message?.model,
                },
              });
            }
          } else if (block.type === 'tool_use' && 'id' in block && 'name' in block) {
            const toolUseId = String(block.id);
            if (ctx.seenToolUseIds.has(toolUseId)) continue;
            ctx.seenToolUseIds.add(toolUseId);

            const toolInput =
              'input' in block && block.input && typeof block.input === 'object'
                ? (block.input as Record<string, unknown>)
                : {};
            ctx.callbacks.onEvent?.({
              type: 'tool_use',
              title: String(block.name),
              content: JSON.stringify(toolInput, null, 2),
              metadata: {
                toolUseId,
                toolName: String(block.name),
                input: toolInput,
              },
            });
          }
        }
        break;
      }

      case 'user': {
        const content = message.message?.content;
        if (!Array.isArray(content)) break;

        for (const block of content) {
          if (!block || typeof block !== 'object') continue;
          if (block.type === 'tool_result' && 'tool_use_id' in block) {
            const formatted = formatToolResultContent('content' in block ? block.content : '');
            const isError = 'is_error' in block ? Boolean(block.is_error) : false;
            ctx.callbacks.onEvent?.({
              type: 'tool_result',
              title: isError ? 'Tool-Fehler' : 'Tool-Ausgabe',
              content: formatted || '(keine Ausgabe)',
              metadata: {
                toolUseId: String(block.tool_use_id),
                isError,
              },
            });
          }
        }
        break;
      }

      case 'tool_progress': {
        ctx.callbacks.onEvent?.({
          type: 'status',
          title: `Tool aktiv: ${message.tool_name}`,
          content: `Läuft seit ${message.elapsed_time_seconds.toFixed(1)}s`,
          metadata: {
            toolUseId: message.tool_use_id,
            toolName: message.tool_name,
            elapsedSeconds: message.elapsed_time_seconds,
            ephemeralProgress: true,
          },
        });
        break;
      }

      case 'result': {
        ctx.onResult(message);
        break;
      }

      default:
        break;
    }
  }
}
