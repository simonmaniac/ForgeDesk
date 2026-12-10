import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  EFFORT_LEVELS,
  WORKSPACE_MODES,
  type AttachmentDto,
  type CoordinatorEventDto,
  type CoordinatorMessageInput,
  type CoordinatorSessionDto,
  type EffortLevel,
  type ThreadEventType,
} from '@forgedesk/shared';
import type { CostTracker } from '../costs/tracker.js';
import type { AppDatabase } from '../db/index.js';
import { coordinatorEvents, coordinatorSessions } from '../db/schema.js';
import type { EngineRegistry } from '../engines/registry.js';
import { buildResponseStylePrompt, type SettingsService } from '../security/settings.js';
import type { AttachmentStore } from '../workspace/attachments.js';
import type { ProjectContextStore } from '../workspace/context-files.js';
import type { DecisionService } from './decision-service.js';
import type { EventBus } from './event-bus.js';
import type { ProjectService } from './project-service.js';
import type { ThreadManager } from './thread-manager.js';

export class CoordinatorManager {
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(
    private readonly db: AppDatabase,
    private readonly projectService: ProjectService,
    private readonly threadManager: ThreadManager,
    private readonly decisionService: DecisionService,
    private readonly contextStore: ProjectContextStore,
    private readonly engineRegistry: EngineRegistry,
    private readonly costTracker: CostTracker,
    private readonly eventBus: EventBus,
    private readonly settingsService: SettingsService,
    private readonly attachmentStore: AttachmentStore,
  ) {}

  private toDto(row: typeof coordinatorSessions.$inferSelect): CoordinatorSessionDto {
    return {
      id: row.id,
      projectId: row.projectId,
      status: row.status as CoordinatorSessionDto['status'],
      model: row.model,
      effort: (row.effort as EffortLevel) || 'medium',
      externalSessionId: row.externalSessionId,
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

  getOrCreateSession(projectId: string): CoordinatorSessionDto {
    const existing = this.db
      .select()
      .from(coordinatorSessions)
      .where(eq(coordinatorSessions.projectId, projectId))
      .get();

    if (existing) {
      return this.toDto(existing);
    }

    const project = this.projectService.getProject(projectId);
    if (!project) {
      throw new Error('Projekt nicht gefunden.');
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .insert(coordinatorSessions)
      .values({
        id,
        projectId,
        status: 'idle',
        model: project.defaultModel,
        effort: project.defaultEffort ?? 'medium',
        externalSessionId: null,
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

    return this.toDto(
      this.db
        .select()
        .from(coordinatorSessions)
        .where(eq(coordinatorSessions.projectId, projectId))
        .get()!,
    );
  }

  getEvents(projectId: string): CoordinatorEventDto[] {
    const rows = this.db
      .select()
      .from(coordinatorEvents)
      .where(eq(coordinatorEvents.projectId, projectId))
      .orderBy(asc(coordinatorEvents.seq))
      .all();

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      seq: row.seq,
      type: row.type as ThreadEventType,
      title: row.title,
      content: row.content,
      metadata: row.metadataJson ? (JSON.parse(row.metadataJson) as Record<string, unknown>) : null,
      createdAt: row.createdAt,
    }));
  }

  private appendEvent(
    projectId: string,
    type: ThreadEventType,
    content: string,
    title?: string | null,
    metadata?: Record<string, unknown> | null,
  ): CoordinatorEventDto {
    const maxRow = this.db
      .select({ maxSeq: sql<number>`COALESCE(MAX(${coordinatorEvents.seq}), 0)` })
      .from(coordinatorEvents)
      .where(eq(coordinatorEvents.projectId, projectId))
      .get();

    const seq = Number(maxRow?.maxSeq ?? 0) + 1;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    this.db
      .insert(coordinatorEvents)
      .values({
        id,
        projectId,
        seq,
        type,
        title: title ?? null,
        content,
        metadataJson: metadata ? JSON.stringify(metadata) : null,
        createdAt: now,
      })
      .run();

    const dto: CoordinatorEventDto = {
      id,
      projectId,
      seq,
      type,
      title: title ?? null,
      content,
      metadata: metadata ?? null,
      createdAt: now,
    };

    this.eventBus.emit({ type: 'coordinator:event', payload: dto });
    return dto;
  }

  sendMessage(projectId: string, input: CoordinatorMessageInput): CoordinatorSessionDto {
    const project = this.projectService.getProject(projectId);
    if (!project) {
      throw new Error('Projekt nicht gefunden.');
    }

    const session = this.getOrCreateSession(projectId);
    if (this.activeControllers.has(projectId) || session.status === 'running') {
      throw new Error('Der Koordinator verarbeitet gerade noch eine Anfrage. Bitte warte kurz oder stoppe ihn.');
    }

    const model = input.model ?? session.model ?? project.defaultModel;
    const effort: EffortLevel = input.effort ?? session.effort ?? project.defaultEffort ?? 'medium';
    const now = new Date().toISOString();

    this.db
      .update(coordinatorSessions)
      .set({
        status: 'running',
        model,
        effort,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(coordinatorSessions.projectId, projectId))
      .run();

    const updated = this.getOrCreateSession(projectId);
    this.eventBus.emit({ type: 'coordinator:updated', payload: updated });

    this.appendEvent(projectId, 'user_message', input.prompt, 'Du', {
      model,
      effort,
      ...(input.attachments && input.attachments.length > 0
        ? { attachments: input.attachments }
        : {}),
    });

    void this.executeCoordinatorTurn({
      projectId,
      prompt: input.prompt,
      attachments: input.attachments,
      model,
      effort,
      resumeSessionId: session.externalSessionId,
    });

    return updated;
  }

  abort(projectId: string): boolean {
    const controller = this.activeControllers.get(projectId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  resetSession(projectId: string): CoordinatorSessionDto {
    this.abort(projectId);
    const now = new Date().toISOString();
    this.db.delete(coordinatorEvents).where(eq(coordinatorEvents.projectId, projectId)).run();
    this.db
      .update(coordinatorSessions)
      .set({
        status: 'idle',
        externalSessionId: null,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(coordinatorSessions.projectId, projectId))
      .run();

    const updated = this.getOrCreateSession(projectId);
    this.eventBus.emit({ type: 'coordinator:updated', payload: updated });
    return updated;
  }

  async waitForAll(): Promise<void> {
    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    this.activeControllers.clear();
  }

  private createCoordinatorMcpServer(projectId: string, defaultModel: string, defaultEffort: EffortLevel) {
    return createSdkMcpServer({
      name: 'forgedesk',
      version: '0.2.0',
      alwaysLoad: true,
      instructions:
        'ForgeDesk Koordinator-Tools zur automatischen Verwaltung von Worker-Threads, Entscheidungskarten und Projekt-MEMORY.',
      tools: [
        tool(
          'list_threads',
          'Listet alle bestehenden Worker-Threads dieses Projekts mit ID, Titel, Status, Branch, Modell und Kosten auf. Immer zuerst prüfen, bevor ein neuer Thread gestartet wird.',
          {},
          async () => {
            const list = this.threadManager.listProjectThreads(projectId);
            const summary = list.map((t) => ({
              id: t.id,
              title: t.title,
              status: t.status,
              statusSummary: t.statusSummary,
              model: t.model,
              effort: t.effort,
              branchName: t.branchName,
              workingDirectory: t.workingDirectory,
              totalCostUsd: t.totalCostUsd,
              lastError: t.lastError,
              updatedAt: t.updatedAt,
            }));
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(
                    {
                      count: summary.length,
                      threads: summary,
                    },
                    null,
                    2,
                  ),
                },
              ],
            };
          },
        ),

        tool(
          'get_thread_report',
          'Liest den Status und die letzten Ereignisse/Ergebnisse eines bestimmten Worker-Threads aus.',
          {
            threadId: z.string().describe('ID des Worker-Threads'),
          },
          async ({ threadId }) => {
            const thread = this.threadManager.getThread(threadId);
            if (!thread || thread.projectId !== projectId) {
              return {
                isError: true,
                content: [{ type: 'text', text: `Thread ${threadId} nicht gefunden.` }],
              };
            }
            const events = this.threadManager.getThreadEvents(threadId);
            const recent = events.slice(-15).map((e) => ({
              seq: e.seq,
              type: e.type,
              title: e.title,
              content: e.content.slice(0, 1500),
              createdAt: e.createdAt,
            }));
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({ thread, recentEvents: recent }, null, 2),
                },
              ],
            };
          },
        ),

        tool(
          'spawn_thread',
          'Startet einen neuen, autonomen Worker-Thread für eine konkrete Implementierungs-, Analyse- oder Infrastrukturaufgabe. Nutze git_worktree für Code-Änderungen in Git-Repos, damit parallele Threads sich nicht überschneiden.',
          {
            title: z.string().min(2).max(120).describe('Kurzer, klarer Titel für den Thread'),
            goal: z
              .string()
              .min(5)
              .describe('Ausführlicher, präziser Arbeitsauftrag für den Worker-Thread'),
            targetId: z
              .string()
              .optional()
              .describe('Optionale Target-ID eines verknüpften Projektordners/Repos'),
            workspaceMode: z
              .enum(WORKSPACE_MODES)
              .optional()
              .describe('git_worktree (Standard für Git-Codeänderungen), direct_folder oder infra_shell'),
            model: z.string().optional().describe('Optionales Modell (Standard: Projektmodell)'),
            effort: z
              .enum(EFFORT_LEVELS)
              .optional()
              .describe('Optionaler Effort: low, medium oder high'),
          },
          async ({ title, goal, targetId, workspaceMode, model, effort }) => {
            try {
              const project = this.projectService.getProject(projectId);
              const hasGitTarget = project?.targets.some((t) => t.isGitRepo) ?? false;
              const resolvedMode =
                workspaceMode ?? (hasGitTarget ? 'git_worktree' : 'direct_folder');

              const created = this.threadManager.createAndStartThread(projectId, {
                title,
                prompt: goal,
                targetId: targetId ?? null,
                workspaceMode: resolvedMode,
                model: model || defaultModel,
                effort: effort || defaultEffort,
              });

              this.appendEvent(
                projectId,
                'status',
                `Worker-Thread gestartet: "${created.title}"${created.branchName ? ` (Branch: ${created.branchName})` : ''}`,
                'Thread gestartet',
                {
                  action: 'spawn_thread',
                  threadId: created.id,
                  threadTitle: created.title,
                  branchName: created.branchName,
                },
              );

              return {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(
                      {
                        started: true,
                        threadId: created.id,
                        title: created.title,
                        status: created.status,
                        branchName: created.branchName,
                        workingDirectory: created.workingDirectory,
                      },
                      null,
                      2,
                    ),
                  },
                ],
              };
            } catch (err) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: `Thread konnte nicht gestartet werden: ${err instanceof Error ? err.message : String(err)}`,
                  },
                ],
              };
            }
          },
        ),

        tool(
          'steer_thread',
          'Sendet eine Folgeanweisung an einen bestehenden, nicht laufenden Worker-Thread, um dort weiterzuarbeiten statt einen doppelten Thread anzulegen.',
          {
            threadId: z.string().describe('ID des bestehenden Worker-Threads'),
            instruction: z.string().min(3).describe('Konkrete Folgeanweisung für den Thread'),
            model: z.string().optional(),
            effort: z.enum(EFFORT_LEVELS).optional(),
          },
          async ({ threadId, instruction, model, effort }) => {
            try {
              const existing = this.threadManager.getThread(threadId);
              if (!existing || existing.projectId !== projectId) {
                return {
                  isError: true,
                  content: [{ type: 'text', text: `Thread ${threadId} nicht gefunden.` }],
                };
              }

              const updated = this.threadManager.steerThread(threadId, {
                prompt: instruction,
                model,
                effort,
              });

              this.appendEvent(
                projectId,
                'status',
                `Folgeanweisung an Thread "${updated.title}" gesendet`,
                'Thread gesteuert',
                {
                  action: 'steer_thread',
                  threadId: updated.id,
                  threadTitle: updated.title,
                },
              );

              return {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(
                      {
                        steered: true,
                        threadId: updated.id,
                        title: updated.title,
                        status: updated.status,
                      },
                      null,
                      2,
                    ),
                  },
                ],
              };
            } catch (err) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: `Thread konnte nicht gesteuert werden: ${err instanceof Error ? err.message : String(err)}`,
                  },
                ],
              };
            }
          },
        ),

        tool(
          'create_decision_card',
          'Erstellt eine interaktive Entscheidungskarte ("Needs you") mit klickbaren Optionen (A/B/C) für den Benutzer, wenn eine Architekturentscheidung, Klärung oder Freigabe nötig ist.',
          {
            title: z.string().min(2).max(140).describe('Kurze Überschrift der Entscheidung'),
            summary: z.string().min(5).describe('Kontext und konkrete Frage an den Benutzer'),
            options: z
              .array(
                z.object({
                  key: z.string().min(1).max(8).describe('z. B. A, B, C'),
                  label: z.string().min(1).max(120),
                  description: z.string().max(300).optional(),
                  recommended: z.boolean().optional(),
                }),
              )
              .min(2)
              .max(5),
            threadId: z.string().optional().describe('Optional verknüpfte Thread-ID'),
            allowFreeText: z.boolean().optional().default(true),
          },
          async ({ title, summary, options, threadId, allowFreeText }) => {
            const card = this.decisionService.createCard({
              projectId,
              threadId: threadId ?? null,
              title,
              summary,
              options,
              allowFreeText,
            });
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({ created: true, decisionCardId: card.id, title: card.title }),
                },
              ],
            };
          },
        ),

        tool(
          'update_thread_status',
          'Aktualisiert Status und optionale Kurz-Zusammenfassung eines bestehenden Worker-Threads (z. B. als "completed"/Gelöst markieren, auf "waiting_for_user" setzen wenn der Benutzer etwas tun muss, oder zurück auf "idle").',
          {
            threadId: z.string().describe('ID des Worker-Threads'),
            status: z
              .enum(['waiting_for_user', 'idle', 'completed', 'archived'])
              .describe('Neuer Status: waiting_for_user (Wartet auf dich), idle (Inaktiv/Bereit), completed (Gelöst) oder archived'),
            statusSummary: z
              .string()
              .max(240)
              .optional()
              .describe('Optionale knappe Einzeiler-Zusammenfassung (z. B. was offen ist oder was gelöst wurde)'),
          },
          async ({ threadId, status, statusSummary }) => {
            const existing = this.threadManager.getThread(threadId);
            if (!existing || existing.projectId !== projectId) {
              return {
                isError: true,
                content: [{ type: 'text', text: `Thread ${threadId} nicht gefunden.` }],
              };
            }
            if (existing.status === 'running') {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: `Thread "${existing.title}" läuft aktuell noch und kann erst nach Abschluss umgestellt werden.`,
                  },
                ],
              };
            }
            const updated = this.threadManager.updateThread(threadId, {
              status,
              ...(statusSummary !== undefined ? { statusSummary } : {}),
            });
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    updated: true,
                    threadId: updated?.id,
                    title: updated?.title,
                    status: updated?.status,
                    statusSummary: updated?.statusSummary,
                  }),
                },
              ],
            };
          },
        ),

        tool(
          'update_project_memory',
          'Aktualisiert oder ergänzt einen Abschnitt in der projektweiten MEMORY.md (für wichtige Entscheidungen, Architektur-Fakten, Konventionen).',
          {
            section: z.string().min(2).max(100).describe('Name des Abschnitts (z. B. Architektur, Konventionen)'),
            content: z.string().min(2).describe('Markdown-Inhalt für diesen Abschnitt'),
          },
          async ({ section, content }) => {
            this.contextStore.upsertMemorySection(projectId, section, content);
            this.appendEvent(
              projectId,
              'status',
              `MEMORY.md aktualisiert (Abschnitt: ${section})`,
              'Memory aktualisiert',
            );
            return {
              content: [{ type: 'text', text: `MEMORY.md Abschnitt "${section}" wurde gespeichert.` }],
            };
          },
        ),
      ],
    });
  }

  private buildCoordinatorSystemContext(projectId: string): string {
    const project = this.projectService.getProject(projectId);
    const contextFiles = this.contextStore.readAll(projectId);
    const responseStylePrompt = buildResponseStylePrompt(this.settingsService.getResponseStyle());

    const targetsList =
      project?.targets
        .map(
          (t) =>
            `- [${t.id}] ${t.label} (${t.kind}): ${t.path}${t.repoSlug ? ` · GitHub: ${t.repoSlug}` : ''}`,
        )
        .join('\n') || '(noch keine Ordner/Repos verknüpft)';

    // NOTE: Do NOT embed volatile thread lists/costs here — keeping the system prompt stable
    // preserves Anthropic's Prompt Cache across turns (the Coordinator calls `list_threads` on demand).
    return `Du bist der **ForgeDesk Projekt-Koordinator** für das Projekt "${project?.name ?? 'Unbekannt'}".

Deine Rolle & strenge Arbeitsweise (wie Claude Projects):
1. **Hauptchat schlank halten (Dreizeiler-Prinzip):** Der Hauptchat ist nur für kurze, direkte Antworten (ca. 3–10 Zeilen), Status-Infos zu laufenden Threads und schnelle Einzel-Lookups (maximal 1–3 gezielte Datei-Reads). Kippe NIEMALS seitenlange Analysen, komplette Bestandsaufnahmen oder mehrstufige Recherchen direkt in den Hauptchat – das bläht den Hauptkontext dauerhaft auf und macht jede Folgefrage unnötig teuer.
2. **Analysen, Empfehlungen & Code-Aufgaben konsequent in Threads auslagern:**
   - Sobald eine Frage eine tiefere Codebase-Analyse, Funktions-Empfehlungen („Was fehlt noch?"), Architektur-Review, Recherche über mehrere Dateien/Repos **oder** Code-/Konfigurationsänderungen erfordert: **Starte sofort einen eigenen Worker-Thread über \`spawn_thread\`** (oder steuere einen thematisch passenden bestehenden Thread über \`steer_thread\`).
   - Nutze \`workspaceMode: "direct_folder"\` für reine Analyse-/Recherche-Threads und \`workspaceMode: "git_worktree"\` für schreibende Code-Änderungen in Git-Repos.
   - Antworte im Hauptchat danach nur knapp in 2–4 Zeilen mit dem Titel des gestarteten Threads und woran er arbeitet.
3. **Bestehende Threads immer zuerst prüfen:** Nutze \`list_threads\` (und bei Bedarf \`get_thread_report\`), bevor du einen neuen Thread anlegst, um Duplikate zu vermeiden und Statusfragen aktuell zu beantworten.
4. **Thread-Status pflegen:** Wenn der Benutzer ein Thema als erledigt bezeichnet, markiere den Thread über \`update_thread_status\` als \`completed\` (Gelöst). Wenn ein Thread auf eine Eingabe wartet, setze ihn auf \`waiting_for_user\`.
5. **Entscheidungskarten & Memory:** Nutze \`create_decision_card\` bei echten Optionen/Freigaben und \`update_project_memory\` für wichtige dauerhafte Entscheidungen in MEMORY.md.
6. Antworte immer klar, strukturiert und auf Deutsch.

${responseStylePrompt}

=== Projekt-Targets ===
${targetsList}

=== INSTRUCTIONS.md ===
${contextFiles.instructions.trim()}

=== MEMORY.md ===
${contextFiles.memory.trim()}`;
  }

  private async executeCoordinatorTurn(params: {
    projectId: string;
    prompt: string;
    attachments?: AttachmentDto[];
    model: string;
    effort: EffortLevel;
    resumeSessionId: string | null;
  }): Promise<void> {
    const controller = new AbortController();
    this.activeControllers.set(params.projectId, controller);

    const beforeSession = this.getOrCreateSession(params.projectId);
    const prevTotals = {
      costUsd: beforeSession.totalCostUsd,
      inputTokens: beforeSession.totalInputTokens,
      outputTokens: beforeSession.totalOutputTokens,
      cacheReadTokens: beforeSession.totalCacheReadTokens,
      cacheWriteTokens: beforeSession.totalCacheWriteTokens,
    };

    try {
      const project = this.projectService.getProject(params.projectId);
      if (!project) throw new Error('Projekt nicht gefunden.');

      const folderTargets = project.targets.filter(
        (t) => (t.kind === 'local_folder' || t.kind === 'git_repo') && fs.existsSync(t.path),
      );
      const primaryDir =
        folderTargets.find((t) => t.isDefault)?.path ?? folderTargets[0]?.path ?? os.homedir();
      const additionalDirectories = folderTargets
        .filter((t) => t.path !== primaryDir)
        .map((t) => t.path);

      const uploadsDir = this.attachmentStore.getProjectUploadsDir(params.projectId);
      if (fs.existsSync(uploadsDir) && !additionalDirectories.includes(uploadsDir)) {
        additionalDirectories.push(uploadsDir);
      }

      const adapter = this.engineRegistry.get(project.defaultEngine);
      const mcpServer = this.createCoordinatorMcpServer(
        params.projectId,
        params.model,
        params.effort,
      );

      const maxTurns = this.settingsService.getCoordinatorMaxTurns();
      const maxBudgetUsd = this.settingsService.getCoordinatorMaxBudgetUsd();

      const result = await adapter.runTurn(
        {
          threadId: `coordinator-${params.projectId}`,
          prompt: params.prompt,
          attachments: params.attachments,
          model: params.model,
          effort: params.effort,
          workingDirectory: primaryDir,
          additionalDirectories,
          // Coordinator is read-only & blocks hidden SDK Agent/Task subagents so deep work goes into visible ForgeDesk worker threads
          permissionProfile: 'read_only',
          resumeSessionId: params.resumeSessionId,
          systemContext: this.buildCoordinatorSystemContext(params.projectId),
          mcpServers: { forgedesk: mcpServer },
          disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Agent', 'Task'],
          maxTurns: maxTurns > 0 ? maxTurns : undefined,
          maxBudgetUsd: maxBudgetUsd > 0 ? maxBudgetUsd : undefined,
          abortSignal: controller.signal,
        },
        {
          onSessionId: (sessionId) => {
            const now = new Date().toISOString();
            this.db
              .update(coordinatorSessions)
              .set({ externalSessionId: sessionId, updatedAt: now })
              .where(eq(coordinatorSessions.projectId, params.projectId))
              .run();
            this.eventBus.emit({
              type: 'coordinator:updated',
              payload: this.getOrCreateSession(params.projectId),
            });
          },
          onDelta: (delta, streamKind) => {
            this.eventBus.emit({
              type: 'coordinator:delta',
              payload: {
                projectId: params.projectId,
                delta,
                streamKind,
              },
            });
          },
          onEvent: (event) => {
            if (event.metadata?.ephemeralProgress) {
              return;
            }
            this.appendEvent(
              params.projectId,
              event.type,
              event.content,
              event.title,
              event.metadata,
            );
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

      if (deltaCostUsd > 0 || deltaInputTokens > 0 || deltaOutputTokens > 0) {
        this.costTracker.recordUsage({
          projectId: params.projectId,
          threadId: null,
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

      const now = new Date().toISOString();
      this.db
        .update(coordinatorSessions)
        .set({
          status: result.aborted ? 'idle' : result.isError ? 'failed' : 'idle',
          externalSessionId: result.sessionId ?? beforeSession.externalSessionId ?? null,
          totalCostUsd: prevTotals.costUsd + deltaCostUsd,
          totalInputTokens: prevTotals.inputTokens + deltaInputTokens,
          totalOutputTokens: prevTotals.outputTokens + deltaOutputTokens,
          totalCacheReadTokens: prevTotals.cacheReadTokens + deltaCacheReadTokens,
          totalCacheWriteTokens: prevTotals.cacheWriteTokens + deltaCacheWriteTokens,
          lastError: result.isError ? result.errorMessage ?? 'Fehler im Koordinator' : null,
          updatedAt: now,
        })
        .where(eq(coordinatorSessions.projectId, params.projectId))
        .run();

      if (result.aborted) {
        this.appendEvent(params.projectId, 'status', 'Koordinator-Antwort gestoppt.', 'Abgebrochen');
      } else if (result.isError) {
        this.appendEvent(
          params.projectId,
          'error',
          result.errorMessage ?? 'Fehler bei der Koordinator-Ausführung.',
          'Fehler',
        );
      } else {
        this.appendEvent(
          params.projectId,
          'result',
          `Antwort in ${(result.durationMs / 1000).toFixed(1)}s · ${result.numTurns} ${result.numTurns === 1 ? 'Runde' : 'Runden'} · \$${deltaCostUsd.toFixed(4)}`,
          'Abgeschlossen',
          {
            durationMs: result.durationMs,
            numTurns: result.numTurns,
            turnCostUsd: deltaCostUsd,
          },
        );
      }

      this.eventBus.emit({
        type: 'coordinator:updated',
        payload: this.getOrCreateSession(params.projectId),
      });
      this.eventBus.emit({
        type: 'usage:updated',
        payload: this.costTracker.getMonthlySummary(),
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const now = new Date().toISOString();
      this.db
        .update(coordinatorSessions)
        .set({
          status: 'failed',
          lastError: errorMessage,
          updatedAt: now,
        })
        .where(eq(coordinatorSessions.projectId, params.projectId))
        .run();

      this.appendEvent(params.projectId, 'error', errorMessage, 'Fehler');
      this.eventBus.emit({
        type: 'coordinator:updated',
        payload: this.getOrCreateSession(params.projectId),
      });
    } finally {
      this.activeControllers.delete(params.projectId);
    }
  }
}
