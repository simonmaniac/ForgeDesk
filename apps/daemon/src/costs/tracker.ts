import crypto from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { UsageSummaryDto } from '@forgedesk/shared';
import type { AppDatabase } from '../db/index.js';
import { projects, usageLogs } from '../db/schema.js';
import type { SettingsService } from '../security/settings.js';

export interface UsageLogEntryInput {
  projectId: string;
  threadId: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export function getCurrentMonthKey(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export class CostTracker {
  constructor(
    private readonly db: AppDatabase,
    private readonly settings: SettingsService,
  ) {}

  recordUsage(input: UsageLogEntryInput): void {
    const now = new Date();
    this.db
      .insert(usageLogs)
      .values({
        id: crypto.randomUUID(),
        projectId: input.projectId,
        threadId: input.threadId,
        provider: input.provider,
        model: input.model,
        inputTokens: Math.max(0, Math.round(input.inputTokens)),
        outputTokens: Math.max(0, Math.round(input.outputTokens)),
        cacheReadTokens: Math.max(0, Math.round(input.cacheReadTokens)),
        cacheWriteTokens: Math.max(0, Math.round(input.cacheWriteTokens)),
        costUsd: Math.max(0, Number(input.costUsd.toFixed(6))),
        monthKey: getCurrentMonthKey(now),
        createdAt: now.toISOString(),
      })
      .run();
  }

  getMonthlySummary(monthKey = getCurrentMonthKey()): UsageSummaryDto {
    const budget = this.settings.getMonthlyBudgetUsd();

    const totals = this.db
      .select({
        spentUsd: sql<number>`COALESCE(SUM(${usageLogs.costUsd}), 0)`,
        inputTokens: sql<number>`COALESCE(SUM(${usageLogs.inputTokens}), 0)`,
        outputTokens: sql<number>`COALESCE(SUM(${usageLogs.outputTokens}), 0)`,
        cacheReadTokens: sql<number>`COALESCE(SUM(${usageLogs.cacheReadTokens}), 0)`,
        cacheWriteTokens: sql<number>`COALESCE(SUM(${usageLogs.cacheWriteTokens}), 0)`,
      })
      .from(usageLogs)
      .where(eq(usageLogs.monthKey, monthKey))
      .get();

    const spentUsd = Number((totals?.spentUsd ?? 0).toFixed(6));
    const inputTokens = Number(totals?.inputTokens ?? 0);
    const outputTokens = Number(totals?.outputTokens ?? 0);
    const cacheReadTokens = Number(totals?.cacheReadTokens ?? 0);
    const cacheWriteTokens = Number(totals?.cacheWriteTokens ?? 0);

    const totalPromptTokens = inputTokens + cacheReadTokens + cacheWriteTokens;
    const cacheHitRate =
      totalPromptTokens > 0 ? Number(((cacheReadTokens / totalPromptTokens) * 100).toFixed(1)) : 0;

    const remainingUsd = Number(Math.max(0, budget - spentUsd).toFixed(4));
    const percentUsed =
      budget > 0 ? Number(Math.min(100, (spentUsd / budget) * 100).toFixed(1)) : 0;

    const projectRows = this.db
      .select({
        projectId: usageLogs.projectId,
        projectName: projects.name,
        spentUsd: sql<number>`COALESCE(SUM(${usageLogs.costUsd}), 0)`,
      })
      .from(usageLogs)
      .innerJoin(projects, eq(usageLogs.projectId, projects.id))
      .where(eq(usageLogs.monthKey, monthKey))
      .groupBy(usageLogs.projectId, projects.name)
      .all();

    return {
      monthKey,
      monthlyBudgetUsd: budget,
      monthlySpentUsd: spentUsd,
      monthlyRemainingUsd: remainingUsd,
      monthlyPercentUsed: percentUsed,
      monthlyInputTokens: inputTokens,
      monthlyOutputTokens: outputTokens,
      monthlyCacheReadTokens: cacheReadTokens,
      monthlyCacheWriteTokens: cacheWriteTokens,
      cacheHitRate,
      byProject: projectRows
        .map((row) => ({
          projectId: row.projectId,
          projectName: row.projectName,
          spentUsd: Number(row.spentUsd.toFixed(6)),
        }))
        .sort((a, b) => b.spentUsd - a.spentUsd),
    };
  }
}
