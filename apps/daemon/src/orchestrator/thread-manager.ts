import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { asc, desc, eq, sql } from 'drizzle-orm';
import type {
  AttachmentDto,
  CreateThreadInput,
  EffortLevel,
  EngineId,
  PermissionProfile,
  SteerThreadInput,
  ThreadDto,
  ThreadEventDto,
  ThreadEventType,
  ThreadStatus,
  UpdateThreadInput,
  WorkspaceMode,
} from '@forgedesk/shared';
import type { CostTracker } from '../costs/tracker.js';
import type { AppDatabase } from '../db/index.js';
import { decisionCards, projectTargets, threadEvents, threads } from '../db/schema.js';
import type { EngineRegistry } from '../engines/registry.js';
import { buildResponseStylePrompt, type SettingsService } from '../security/settings.js';
import type { AttachmentStore } from '../workspace/attachments.js';
import type { ProjectContextStore } from '../workspace/context-files.js';
import type { GitWorktreeManager } from '../workspace/worktree.js';
import type { EventBus } from './event-bus.js';
import type { ProjectService } from './project-service.js';

function cleanOneLine(raw: string, maxLen = 140): string {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/^[-*•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

const USER_ACTION_REGEX =
  /(\?\s*$|\b(soll ich|möchtest du|willst du|darf ich|sag bescheid|gib (kurz )?bescheid|bitte bestätige|bitte entscheide|schreib\b.*\bthread|wähle\b|option [ab]|wie möchtest du|welchen weg|let me know|would you like|should i|please confirm)\b)/i;

function inferPostTurnStatus(params: {
  finalText: string;
  hasPendingDecision: boolean;
  isError: boolean;
  errorMessage?: string;
  aborted?: boolean;
}): { status: ThreadStatus; statusSummary: string | null } {
  if (params.aborted) {
    return { status: 'idle', statusSummary: 'Vom Benutzer gestoppt – bereit für Folgeanweisung' };
  }
  if (params.isError) {
    return {
      status: 'failed',
      statusSummary: cleanOneLine(params.errorMessage || 'Fehler bei der Ausführung'),
    };
  }
  if (params.hasPendingDecision) {
    return {
      status: 'waiting_for_user',
      statusSummary: 'Offene Entscheidungskarte wartet auf deine Auswahl',
    };
  }

  const lines = params.finalText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('```'));

  if (lines.length === 0) {
    return { status: 'idle', statusSummary: 'Turn abgeschlossen' };
  }

  // Check the trailing lines for a direct question or call to action for the user
  const tailLines = lines.slice(-4);
  for (let i = tailLines.length - 1; i >= 0; i--) {
    const candidate = cleanOneLine(tailLines[i]!);
    if (candidate.length >= 6 && USER_ACTION_REGEX.test(candidate)) {
      return {
        status: 'waiting_for_user',
        statusSummary: candidate,
      };
    }
  }

  // Otherwise keep thread idle (ready for follow-up or 1-click "Gelöst") with concise takeaway
  const firstMeaningful =
    lines.find((l) => !l.startsWith('#') && cleanOneLine(l).length >= 12) ?? lines[lines.length - 1]!;
  return {
    status: 'idle',
    statusSummary: cleanOneLine(firstMeaningful),
  };
}

export class ThreadManager {
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(
    private readonly db: AppDatabase,
    private readonly projectService: ProjectService,
    private readonly engineRegistry: EngineRegistry,
    private readonly costTracker: CostTracker,
    private readonly eventBus: EventBus,
    private readonly contextStore: ProjectContextStore,
    private readonly worktreeManager: GitWorktreeManager,
    private readonly settingsService: SettingsService,
    private readonly attachmentStore: AttachmentStore,
  ) {}

  private toDto(row: typeof threads.$inferSelect): ThreadDto {
    return {
      id: row.id,
      projectId: row.projectId,
      targetId: row.targetId,
      title: row.title,
      status: row.status as ThreadStatus,
      statusSummary: row.statusSummary ?? null,
      workspaceMode: row.workspaceMode as WorkspaceMode,
      workingDirectory: row.workingDirectory,
      engine: row.engine as EngineId,
      model: row.model,
      effort: (row.effort as EffortLevel) || 'medium',
      externalSessionId: row.externalSessionId,
      branchName: row.branchName,
      worktreePath: row.worktreePath,
      prUrl: row.prUrl,
      prNumber: row.prNumber,
      totalCostUsd: Number(row.totalCostUsd.toFixed(6)),
      totalInputTokens: row.totalInputTokens,
      totalOutputTokens: row.totalOutputTokens,
      totalCacheReadTokens: row.totalCacheReadTokens,
      totalCacheWriteTokens: row.totalCacheWriteTokens,
      lastError: row.lastError,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  getThread(threadId: string): ThreadDto | null {
    const row = this.db.select().from(threads).where(eq(threads.id, threadId)).get();
    return row ? this.toDto(row) : null;
  }

  listProjectThreads(projectId: string): ThreadDto[] {
    const rows = this.db
      .select()
      .from(threads)
      .where(eq(threads.projectId, projectId))
      .orderBy(desc(threads.updatedAt))
      .all();

    return rows.map((r) => this.toDto(r));
  }

  getThreadEvents(threadId: string): ThreadEventDto[] {
    const rows = this.db
      .select()
      .from(threadEvents)
      .where(eq(threadEvents.threadId, threadId))
      .orderBy(asc(threadEvents.seq))
      .all();

    return rows.map((row) => ({
      id: row.id,
      threadId: row.threadId,
      seq: row.seq,
      type: row.type as ThreadEventType,
      title: row.title,
      content: row.content,
      metadata: row.metadataJson ? (JSON.parse(row.metadataJson) as Record<string, unknown>) : null,
      createdAt: row.createdAt,
    }));
  }

  private appendEvent(
    threadId: string,
    type: ThreadEventType,
    content: string,
    title?: string | null,
    metadata?: Record<string, unknown> | null,
  ): ThreadEventDto {
    const maxRow = this.db
      .select({ maxSeq: sql<number>`COALESCE(MAX(${threadEvents.seq}), 0)` })
      .from(threadEvents)
      .where(eq(threadEvents.threadId, threadId))
      .get();

    const seq = Number(maxRow?.maxSeq ?? 0) + 1;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    this.db
      .insert(threadEvents)
      .values({
        id,
        threadId,
        seq,
        type,
        title: title ?? null,
        content,
        metadataJson: metadata ? JSON.stringify(metadata) : null,
        createdAt: now,
      })
      .run();

    const dto: ThreadEventDto = {
      id,
      threadId,
      seq,
      type,
      title: title ?? null,
      content,
      metadata: metadata ?? null,
      createdAt: now,
    };

    this.eventBus.emit({ type: 'thread:event', payload: dto });
    return dto;
  }

  createAndStartThread(projectId: string, input: CreateThreadInput): ThreadDto {
    const project = this.projectService.getProject(projectId);
    if (!project) {
      throw new Error('Projekt nicht gefunden.');
    }

    const folderTargets = project.targets.filter(
      (t) => t.kind === 'local_folder' || t.kind === 'git_repo',
    );
    const chosenTarget = input.targetId
      ? project.targets.find((t) => t.id === input.targetId) ?? null
      : folderTargets.find((t) => t.isDefault) ?? folderTargets[0] ?? null;

    let workingDirectory = os.homedir();
    let workspaceMode: WorkspaceMode = input.workspaceMode ?? 'direct_folder';
    let branchName: string | null = null;
    let worktreePath: string | null = null;

    if (chosenTarget && (chosenTarget.kind === 'local_folder' || chosenTarget.kind === 'git_repo')) {
      if (!fs.existsSync(chosenTarget.path)) {
        throw new Error(
          `Der verknüpfte Ordner "${chosenTarget.path}" existiert lokal nicht. Bitte prüfe den Pfad in den Projekt-Targets.`,
        );
      }
      workingDirectory = chosenTarget.path;

      if (workspaceMode === 'git_worktree' && chosenTarget.isGitRepo) {
        const createdWt = this.worktreeManager.createWorktree(chosenTarget.path, input.title);
        if (createdWt) {
          workingDirectory = createdWt.worktreePath;
          worktreePath = createdWt.worktreePath;
          branchName = createdWt.branchName;
        } else {
          workspaceMode = 'direct_folder';
        }
      }
    }

    const additionalDirectories = folderTargets
      .filter((t) => t.id !== chosenTarget?.id && fs.existsSync(t.path))
      .map((t) => t.path);

    const threadId = crypto.randomUUID();
    const now = new Date().toISOString();
    const engine: EngineId = input.engine ?? project.defaultEngine;
    const model = input.model ?? project.defaultModel;
    const effort: EffortLevel = input.effort ?? project.defaultEffort ?? 'medium';

    this.db
      .insert(threads)
      .values({
        id: threadId,
        projectId,
        targetId: chosenTarget?.id ?? null,
        title: input.title,
        status: 'running',
        statusSummary: 'Arbeitet autonom…',
        workspaceMode,
        workingDirectory,
        engine,
        model,
        effort,
        externalSessionId: null,
        branchName,
        worktreePath,
        prUrl: null,
        prNumber: null,
        totalCostUsd: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCacheReadTokens: 0,
        totalCacheWriteTokens: 0,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const created = this.getThread(threadId)!;
    this.eventBus.emit({ type: 'thread:created', payload: created });
    this.projectService.emitProjectUpdated(projectId);

    this.appendEvent(threadId, 'user_message', input.prompt, 'Aufgabe gestartet', {
      model,
      effort,
      workingDirectory,
      branchName,
      ...(input.attachments && input.attachments.length > 0
        ? { attachments: input.attachments }
        : {}),
    });

    if (branchName && worktreePath) {
      this.appendEvent(
        threadId,
        'status',
        `Isolierter Git-Worktree auf Branch "${branchName}" erstellt (${worktreePath})`,
        'Git-Worktree aktiv',
        { branchName, worktreePath },
      );
    }

    const uploadsDir = this.attachmentStore.getProjectUploadsDir(projectId);
    if (fs.existsSync(uploadsDir) && !additionalDirectories.includes(uploadsDir)) {
      additionalDirectories.push(uploadsDir);
    }

    void this.executeTurn({
      threadId,
      projectId,
      prompt: input.prompt,
      attachments: input.attachments,
      model,
      effort,
      engine,
      workingDirectory,
      additionalDirectories,
      permissionProfile: input.permissionProfile ?? project.permissionProfile,
      resumeSessionId: null,
    });

    return created;
  }

  steerThread(threadId: string, input: SteerThreadInput): ThreadDto {
    const thread = this.getThread(threadId);
    if (!thread) {
      throw new Error('Thread nicht gefunden.');
    }
    if (this.activeControllers.has(threadId) || thread.status === 'running') {
      throw new Error('Dieser Thread läuft aktuell noch. Bitte warte kurz oder brich ihn zuerst ab.');
    }

    const project = this.projectService.getProject(thread.projectId);
    if (!project) {
      throw new Error('Zugehöriges Projekt nicht gefunden.');
    }

    const nextModel = input.model ?? thread.model;
    const nextEffort: EffortLevel = input.effort ?? thread.effort ?? project.defaultEffort ?? 'medium';
    const now = new Date().toISOString();

    this.db
      .update(threads)
      .set({
        status: 'running',
        statusSummary: 'Arbeitet autonom…',
        model: nextModel,
        effort: nextEffort,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(threads.id, threadId))
      .run();

    const updated = this.getThread(threadId)!;
    this.eventBus.emit({ type: 'thread:updated', payload: updated });
    this.projectService.emitProjectUpdated(thread.projectId);

    this.appendEvent(threadId, 'user_message', input.prompt, 'Steuerung', {
      model: nextModel,
      effort: nextEffort,
      resumedSessionId: thread.externalSessionId,
      ...(input.attachments && input.attachments.length > 0
        ? { attachments: input.attachments }
        : {}),
    });

    const workingDirectory =
      thread.workingDirectory && fs.existsSync(thread.workingDirectory)
        ? thread.workingDirectory
        : os.homedir();

    const additionalDirectories = project.targets
      .filter(
        (t) =>
          (t.kind === 'local_folder' || t.kind === 'git_repo') &&
          t.path !== workingDirectory &&
          fs.existsSync(t.path),
      )
      .map((t) => t.path);

    const uploadsDir = this.attachmentStore.getProjectUploadsDir(thread.projectId);
    if (fs.existsSync(uploadsDir) && !additionalDirectories.includes(uploadsDir)) {
      additionalDirectories.push(uploadsDir);
    }

    void this.executeTurn({
      threadId,
      projectId: thread.projectId,
      prompt: input.prompt,
      attachments: input.attachments,
      model: nextModel,
      effort: nextEffort,
      engine: thread.engine,
      workingDirectory,
      additionalDirectories,
      permissionProfile: project.permissionProfile,
      resumeSessionId: thread.externalSessionId,
    });

    return updated;
  }

  updateThread(threadId: string, input: UpdateThreadInput): ThreadDto | null {
    const existing = this.getThread(threadId);
    if (!existing) return null;

    const now = new Date().toISOString();
    let nextSummary =
      input.statusSummary !== undefined ? input.statusSummary : existing.statusSummary;

    if (input.status === 'completed' && input.statusSummary === undefined && !nextSummary) {
      nextSummary = 'Als gelöst markiert';
    }

    this.db
      .update(threads)
      .set({
        title: input.title ?? existing.title,
        status: input.status ?? existing.status,
        statusSummary: nextSummary,
        updatedAt: now,
      })
      .where(eq(threads.id, threadId))
      .run();

    const updated = this.getThread(threadId)!;
    this.eventBus.emit({ type: 'thread:updated', payload: updated });
    this.projectService.emitProjectUpdated(existing.projectId);
    return updated;
  }

  abortThread(threadId: string): boolean {
    const controller = this.activeControllers.get(threadId);
    if (!controller) {
      return false;
    }
    controller.abort();
    return true;
  }

  deleteThread(threadId: string): boolean {
    this.abortThread(threadId);
    const existing = this.getThread(threadId);
    if (!existing) return false;

    if (existing.worktreePath) {
      const target = existing.targetId
        ? this.db
            .select()
            .from(projectTargets)
            .where(eq(projectTargets.id, existing.targetId))
            .get()
        : null;
      this.worktreeManager.removeWorktree(target?.path ?? null, existing.worktreePath);
    }

    this.db.delete(threads).where(eq(threads.id, threadId)).run();
    this.projectService.emitProjectUpdated(existing.projectId);
    return true;
  }

  async waitForAllTurns(): Promise<void> {
    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    this.activeControllers.clear();
  }

  private async executeTurn(params: {
    threadId: string;
    projectId: string;
    prompt: string;
    attachments?: AttachmentDto[];
    model: string;
    effort: EffortLevel;
    engine: EngineId;
    workingDirectory: string;
    additionalDirectories: string[];
    permissionProfile: PermissionProfile;
    resumeSessionId: string | null;
  }): Promise<void> {
    const controller = new AbortController();
    this.activeControllers.set(params.threadId, controller);

    const beforeThread = this.getThread(params.threadId);
    const prevTotals = {
      costUsd: beforeThread?.totalCostUsd ?? 0,
      inputTokens: beforeThread?.totalInputTokens ?? 0,
      outputTokens: beforeThread?.totalOutputTokens ?? 0,
      cacheReadTokens: beforeThread?.totalCacheReadTokens ?? 0,
      cacheWriteTokens: beforeThread?.totalCacheWriteTokens ?? 0,
    };

    try {
      const adapter = this.engineRegistry.get(params.engine);

      const targetRows = this.db
        .select()
        .from(projectTargets)
        .where(eq(projectTargets.projectId, params.projectId))
        .all();

      const infraNotes = targetRows
        .filter((t) => t.kind === 'infra_context')
        .map((t) => `- ${t.label}: ${t.path}`)
        .join('\n');

      const contextFiles = this.contextStore.readAll(params.projectId);
      const contextSections: string[] = [
        buildResponseStylePrompt(this.settingsService.getResponseStyle()),
      ];
      if (contextFiles.instructions.trim()) {
        contextSections.push(`=== INSTRUCTIONS.md ===\n${contextFiles.instructions.trim()}`);
      }
      if (contextFiles.memory.trim()) {
        contextSections.push(`=== MEMORY.md ===\n${contextFiles.memory.trim()}`);
      }
      if (infraNotes) {
        contextSections.push(`=== Infrastruktur-Ziele ===\n${infraNotes}`);
      }

      const systemContext = contextSections.length > 0 ? contextSections.join('\n\n') : undefined;
      const workerMaxBudgetUsd = this.settingsService.getWorkerMaxBudgetUsd();

      const result = await adapter.runTurn(
        {
          threadId: params.threadId,
          prompt: params.prompt,
          attachments: params.attachments,
          model: params.model,
          effort: params.effort,
          workingDirectory: params.workingDirectory,
          additionalDirectories: params.additionalDirectories,
          permissionProfile: params.permissionProfile,
          resumeSessionId: params.resumeSessionId,
          systemContext,
          maxBudgetUsd: workerMaxBudgetUsd > 0 ? workerMaxBudgetUsd : undefined,
          abortSignal: controller.signal,
        },
        {
          onSessionId: (sessionId) => {
            const now = new Date().toISOString();
            this.db
              .update(threads)
              .set({ externalSessionId: sessionId, updatedAt: now })
              .where(eq(threads.id, params.threadId))
              .run();
            const current = this.getThread(params.threadId);
            if (current) {
              this.eventBus.emit({ type: 'thread:updated', payload: current });
            }
          },
          onDelta: (delta, streamKind) => {
            this.eventBus.emit({
              type: 'thread:delta',
              payload: {
                threadId: params.threadId,
                delta,
                streamKind,
              },
            });
          },
          onEvent: (event) => {
            if (event.metadata?.ephemeralProgress) {
              this.eventBus.emit({
                type: 'thread:event',
                payload: {
                  id: `ephemeral-${Date.now()}`,
                  threadId: params.threadId,
                  seq: -1,
                  type: event.type,
                  title: event.title ?? null,
                  content: event.content,
                  metadata: event.metadata ?? null,
                  createdAt: new Date().toISOString(),
                },
              });
              return;
            }
            this.appendEvent(
              params.threadId,
              event.type,
              event.content,
              event.title,
              event.metadata,
            );

            if (event.type === 'tool_use' && event.title) {
              const liveSummary = `Arbeitet autonom: ${event.title}`;
              this.db
                .update(threads)
                .set({ statusSummary: liveSummary, updatedAt: new Date().toISOString() })
                .where(eq(threads.id, params.threadId))
                .run();
              const current = this.getThread(params.threadId);
              if (current) {
                this.eventBus.emit({ type: 'thread:updated', payload: current });
              }
            }
          },
        },
      );

      let deltaCostUsd = result.usage.costUsd;
      let deltaInputTokens = result.usage.inputTokens;
      let deltaOutputTokens = result.usage.outputTokens;
      let deltaCacheReadTokens = result.usage.cacheReadTokens;
      let deltaCacheWriteTokens = result.usage.cacheWriteTokens;

      if (result.usage.isCumulative) {
        deltaCostUsd =
          result.usage.costUsd >= prevTotals.costUsd
            ? result.usage.costUsd - prevTotals.costUsd
            : result.usage.costUsd;
        deltaInputTokens =
          result.usage.inputTokens >= prevTotals.inputTokens
            ? result.usage.inputTokens - prevTotals.inputTokens
            : result.usage.inputTokens;
        deltaOutputTokens =
          result.usage.outputTokens >= prevTotals.outputTokens
            ? result.usage.outputTokens - prevTotals.outputTokens
            : result.usage.outputTokens;
        deltaCacheReadTokens =
          result.usage.cacheReadTokens >= prevTotals.cacheReadTokens
            ? result.usage.cacheReadTokens - prevTotals.cacheReadTokens
            : result.usage.cacheReadTokens;
        deltaCacheWriteTokens =
          result.usage.cacheWriteTokens >= prevTotals.cacheWriteTokens
            ? result.usage.cacheWriteTokens - prevTotals.cacheWriteTokens
            : result.usage.cacheWriteTokens;
      }

      const nextCostUsd = prevTotals.costUsd + deltaCostUsd;
      const nextInputTokens = prevTotals.inputTokens + deltaInputTokens;
      const nextOutputTokens = prevTotals.outputTokens + deltaOutputTokens;
      const nextCacheReadTokens = prevTotals.cacheReadTokens + deltaCacheReadTokens;
      const nextCacheWriteTokens = prevTotals.cacheWriteTokens + deltaCacheWriteTokens;

      if (deltaCostUsd > 0 || deltaInputTokens > 0 || deltaOutputTokens > 0) {
        this.costTracker.recordUsage({
          projectId: params.projectId,
          threadId: params.threadId,
          provider: 'anthropic',
          model: params.model,
          inputTokens: deltaInputTokens,
          outputTokens: deltaOutputTokens,
          cacheReadTokens: deltaCacheReadTokens,
          cacheWriteTokens: deltaCacheWriteTokens,
          costUsd: deltaCostUsd,
          numTurns: result.numTurns,
        });
      }

      const pendingDecision = this.db
        .select({ id: decisionCards.id })
        .from(decisionCards)
        .where(
          sql`${decisionCards.threadId} = ${params.threadId} AND ${decisionCards.status} = 'pending'`,
        )
        .get();

      const { status: finalStatus, statusSummary } = inferPostTurnStatus({
        finalText: result.finalText,
        hasPendingDecision: Boolean(pendingDecision),
        isError: result.isError,
        errorMessage: result.errorMessage,
        aborted: result.aborted,
      });

      const now = new Date().toISOString();
      this.db
        .update(threads)
        .set({
          status: finalStatus,
          statusSummary,
          externalSessionId: result.sessionId ?? beforeThread?.externalSessionId ?? null,
          totalCostUsd: nextCostUsd,
          totalInputTokens: nextInputTokens,
          totalOutputTokens: nextOutputTokens,
          totalCacheReadTokens: nextCacheReadTokens,
          totalCacheWriteTokens: nextCacheWriteTokens,
          lastError: result.isError ? result.errorMessage ?? 'Unbekannter Fehler' : null,
          updatedAt: now,
        })
        .where(eq(threads.id, params.threadId))
        .run();

      if (result.aborted) {
        this.appendEvent(
          params.threadId,
          'status',
          'Ausführung vom Benutzer abgebrochen. Der Thread kann jederzeit weiter gesteuert werden.',
          'Abgebrochen',
        );
      } else if (result.isError) {
        this.appendEvent(
          params.threadId,
          'error',
          result.errorMessage ?? 'Fehler bei der Ausführung.',
          'Ausführungsfehler',
        );
      } else {
        this.appendEvent(
          params.threadId,
          'result',
          `Turn abgeschlossen in ${(result.durationMs / 1000).toFixed(1)}s · ${result.numTurns} ${result.numTurns === 1 ? 'Runde' : 'Runden'} · \$${deltaCostUsd.toFixed(4)} (${deltaInputTokens.toLocaleString('de-DE')} in / ${deltaOutputTokens.toLocaleString('de-DE')} out / ${deltaCacheReadTokens.toLocaleString('de-DE')} cache)`,
          'Turn abgeschlossen',
          {
            durationMs: result.durationMs,
            numTurns: result.numTurns,
            turnCostUsd: deltaCostUsd,
            totalCostUsd: nextCostUsd,
            inputTokens: deltaInputTokens,
            outputTokens: deltaOutputTokens,
            cacheReadTokens: deltaCacheReadTokens,
            cacheWriteTokens: deltaCacheWriteTokens,
          },
        );
      }

      const finalThread = this.getThread(params.threadId);
      if (finalThread) {
        this.eventBus.emit({ type: 'thread:updated', payload: finalThread });
      }
      this.projectService.emitProjectUpdated(params.projectId);
      this.eventBus.emit({
        type: 'usage:updated',
        payload: this.costTracker.getMonthlySummary(),
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const now = new Date().toISOString();
      this.db
        .update(threads)
        .set({
          status: 'failed',
          statusSummary: cleanOneLine(errorMessage),
          lastError: errorMessage,
          updatedAt: now,
        })
        .where(eq(threads.id, params.threadId))
        .run();

      this.appendEvent(params.threadId, 'error', errorMessage, 'Fehler');

      const failedThread = this.getThread(params.threadId);
      if (failedThread) {
        this.eventBus.emit({ type: 'thread:updated', payload: failedThread });
      }
      this.projectService.emitProjectUpdated(params.projectId);
    } finally {
      this.activeControllers.delete(params.threadId);
    }
  }
}
