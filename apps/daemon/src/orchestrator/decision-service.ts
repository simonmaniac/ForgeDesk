import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { DecisionCardDto, DecisionOptionDto, ResolveDecisionInput } from '@forgedesk/shared';
import type { AppDatabase } from '../db/index.js';
import { decisionCards, threads } from '../db/schema.js';
import type { EventBus } from './event-bus.js';
import type { ProjectService } from './project-service.js';

export interface CreateDecisionCardParams {
  projectId: string;
  threadId?: string | null;
  title: string;
  summary: string;
  options: DecisionOptionDto[];
  allowFreeText?: boolean;
}

export class DecisionService {
  constructor(
    private readonly db: AppDatabase,
    private readonly projectService: ProjectService,
    private readonly eventBus: EventBus,
  ) {}

  private toDto(row: typeof decisionCards.$inferSelect): DecisionCardDto {
    let options: DecisionOptionDto[] = [];
    try {
      options = JSON.parse(row.optionsJson) as DecisionOptionDto[];
    } catch {
      options = [];
    }

    return {
      id: row.id,
      projectId: row.projectId,
      threadId: row.threadId,
      title: row.title,
      summary: row.summary,
      options,
      allowFreeText: row.allowFreeText,
      status: row.status as DecisionCardDto['status'],
      selectedKey: row.selectedKey,
      freeTextAnswer: row.freeTextAnswer,
      createdAt: row.createdAt,
      resolvedAt: row.resolvedAt,
    };
  }

  getCard(cardId: string): DecisionCardDto | null {
    const row = this.db.select().from(decisionCards).where(eq(decisionCards.id, cardId)).get();
    return row ? this.toDto(row) : null;
  }

  listProjectDecisions(projectId: string): DecisionCardDto[] {
    const rows = this.db
      .select()
      .from(decisionCards)
      .where(eq(decisionCards.projectId, projectId))
      .orderBy(desc(decisionCards.createdAt))
      .all();
    return rows.map((r) => this.toDto(r));
  }

  listAllPendingDecisions(): DecisionCardDto[] {
    const rows = this.db
      .select()
      .from(decisionCards)
      .where(eq(decisionCards.status, 'pending'))
      .orderBy(desc(decisionCards.createdAt))
      .all();
    return rows.map((r) => this.toDto(r));
  }

  createCard(params: CreateDecisionCardParams): DecisionCardDto {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .insert(decisionCards)
      .values({
        id,
        projectId: params.projectId,
        threadId: params.threadId ?? null,
        title: params.title,
        summary: params.summary,
        optionsJson: JSON.stringify(params.options),
        allowFreeText: params.allowFreeText ?? true,
        status: 'pending',
        selectedKey: null,
        freeTextAnswer: null,
        createdAt: now,
        resolvedAt: null,
      })
      .run();

    if (params.threadId) {
      this.db
        .update(threads)
        .set({ status: 'waiting_for_user', updatedAt: now })
        .where(eq(threads.id, params.threadId))
        .run();
    }

    const created = this.getCard(id)!;
    this.eventBus.emit({ type: 'decision:created', payload: created });
    this.projectService.emitProjectUpdated(params.projectId);
    return created;
  }

  resolveCard(cardId: string, input: ResolveDecisionInput): DecisionCardDto | null {
    const existing = this.getCard(cardId);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .update(decisionCards)
      .set({
        status: 'resolved',
        selectedKey: input.selectedKey ?? null,
        freeTextAnswer: input.freeText ?? null,
        resolvedAt: now,
      })
      .where(eq(decisionCards.id, cardId))
      .run();

    const updated = this.getCard(cardId)!;
    this.eventBus.emit({ type: 'decision:updated', payload: updated });
    this.projectService.emitProjectUpdated(existing.projectId);
    return updated;
  }

  dismissCard(cardId: string): DecisionCardDto | null {
    const existing = this.getCard(cardId);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .update(decisionCards)
      .set({
        status: 'dismissed',
        resolvedAt: now,
      })
      .where(eq(decisionCards.id, cardId))
      .run();

    const updated = this.getCard(cardId)!;
    this.eventBus.emit({ type: 'decision:updated', payload: updated });
    this.projectService.emitProjectUpdated(existing.projectId);
    return updated;
  }
}
