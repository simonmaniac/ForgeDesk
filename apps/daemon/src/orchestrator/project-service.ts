import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { desc, eq, sql } from 'drizzle-orm';
import type {
  CreateProjectInput,
  CreateTargetInput,
  EffortLevel,
  EngineId,
  PermissionProfile,
  ProjectDto,
  ProjectTargetDto,
  TargetKind,
  UpdateProjectInput,
} from '@forgedesk/shared';
import type { AppDatabase } from '../db/index.js';
import { decisionCards, projects, projectTargets, threads } from '../db/schema.js';
import type { EventBus } from './event-bus.js';

export interface PathInspectionResult {
  normalizedPath: string;
  exists: boolean;
  isDirectory: boolean;
  isGitRepo: boolean;
  suggestedLabel: string;
  detectedRepoSlug: string | null;
}

export function parseGitHubSlug(remoteUrl: string): string | null {
  const trimmed = remoteUrl.trim();
  const sshMatch = trimmed.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
  if (sshMatch?.[1]) {
    return sshMatch[1];
  }
  return null;
}

export function inspectLocalPath(inputPath: string): PathInspectionResult {
  const normalizedPath = path.resolve(inputPath.trim());
  let exists = false;
  let isDirectory = false;

  try {
    const stat = fs.statSync(normalizedPath);
    exists = true;
    isDirectory = stat.isDirectory();
  } catch {
    exists = false;
  }

  const isGitRepo = isDirectory && fs.existsSync(path.join(normalizedPath, '.git'));
  let detectedRepoSlug: string | null = null;

  if (isGitRepo) {
    try {
      const remoteUrl = execFileSync('git', ['remote', 'get-url', 'origin'], {
        cwd: normalizedPath,
        encoding: 'utf8',
        timeout: 2000,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      detectedRepoSlug = parseGitHubSlug(remoteUrl);
    } catch {
      // Git remote origin not set or git unavailable
    }
  }

  const suggestedLabel = path.basename(normalizedPath) || normalizedPath;

  return {
    normalizedPath,
    exists,
    isDirectory,
    isGitRepo,
    suggestedLabel,
    detectedRepoSlug,
  };
}

export class ProjectService {
  constructor(
    private readonly db: AppDatabase,
    private readonly eventBus: EventBus,
  ) {}

  private hydrateTarget(row: typeof projectTargets.$inferSelect): ProjectTargetDto {
    let exists: boolean | undefined;
    let isGitRepo: boolean | undefined;

    if (row.kind === 'local_folder' || row.kind === 'git_repo') {
      try {
        const stat = fs.statSync(row.path);
        exists = stat.isDirectory();
        isGitRepo = exists && fs.existsSync(path.join(row.path, '.git'));
      } catch {
        exists = false;
        isGitRepo = false;
      }
    }

    return {
      id: row.id,
      projectId: row.projectId,
      label: row.label,
      kind: row.kind as TargetKind,
      path: row.path,
      repoSlug: row.repoSlug,
      isDefault: row.isDefault,
      exists,
      isGitRepo,
      createdAt: row.createdAt,
    };
  }

  private computeStats(projectId: string): ProjectDto['stats'] {
    const row = this.db
      .select({
        totalThreads: sql<number>`COUNT(*)`,
        runningThreads: sql<number>`COALESCE(SUM(CASE WHEN ${threads.status} IN ('running', 'queued') THEN 1 ELSE 0 END), 0)`,
        waitingThreads: sql<number>`COALESCE(SUM(CASE WHEN ${threads.status} IN ('waiting_for_user', 'failed') THEN 1 ELSE 0 END), 0)`,
        totalCostUsd: sql<number>`COALESCE(SUM(${threads.totalCostUsd}), 0)`,
      })
      .from(threads)
      .where(eq(threads.projectId, projectId))
      .get();

    const pendingDecisionRow = this.db
      .select({
        count: sql<number>`COUNT(*)`,
      })
      .from(decisionCards)
      .where(
        sql`${decisionCards.projectId} = ${projectId} AND ${decisionCards.status} = 'pending'`,
      )
      .get();

    return {
      totalThreads: Number(row?.totalThreads ?? 0),
      runningThreads: Number(row?.runningThreads ?? 0),
      waitingThreads: Number(row?.waitingThreads ?? 0),
      pendingDecisions: Number(pendingDecisionRow?.count ?? 0),
      totalCostUsd: Number((row?.totalCostUsd ?? 0).toFixed(6)),
    };
  }

  getProject(projectId: string): ProjectDto | null {
    const row = this.db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!row) return null;

    const targetRows = this.db
      .select()
      .from(projectTargets)
      .where(eq(projectTargets.projectId, projectId))
      .orderBy(desc(projectTargets.isDefault), projectTargets.createdAt)
      .all();

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      icon: row.icon,
      pinned: row.pinned,
      defaultEngine: row.defaultEngine as EngineId,
      defaultModel: row.defaultModel,
      defaultEffort: (row.defaultEffort as EffortLevel) || 'medium',
      permissionProfile: row.permissionProfile as PermissionProfile,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      targets: targetRows.map((t) => this.hydrateTarget(t)),
      stats: this.computeStats(row.id),
    };
  }

  listProjects(): ProjectDto[] {
    const rows = this.db
      .select()
      .from(projects)
      .orderBy(desc(projects.pinned), desc(projects.updatedAt))
      .all();

    return rows
      .map((r) => this.getProject(r.id))
      .filter((p): p is ProjectDto => p !== null);
  }

  createProject(input: CreateProjectInput): ProjectDto {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .insert(projects)
      .values({
        id,
        name: input.name,
        description: input.description ?? '',
        icon: input.icon ?? 'folder',
        pinned: input.pinned ?? false,
        defaultEngine: input.defaultEngine ?? 'claude',
        defaultModel: input.defaultModel ?? 'sonnet',
        defaultEffort: input.defaultEffort ?? 'medium',
        permissionProfile: input.permissionProfile ?? 'confirm_destructive',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const created = this.getProject(id)!;
    this.eventBus.emit({ type: 'project:updated', payload: created });
    return created;
  }

  updateProject(projectId: string, input: UpdateProjectInput): ProjectDto | null {
    const existing = this.db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .update(projects)
      .set({
        name: input.name ?? existing.name,
        description: input.description ?? existing.description,
        icon: input.icon ?? existing.icon,
        pinned: input.pinned ?? existing.pinned,
        defaultEngine: input.defaultEngine ?? existing.defaultEngine,
        defaultModel: input.defaultModel ?? existing.defaultModel,
        defaultEffort: input.defaultEffort ?? existing.defaultEffort,
        permissionProfile: input.permissionProfile ?? existing.permissionProfile,
        updatedAt: now,
      })
      .where(eq(projects.id, projectId))
      .run();

    const updated = this.getProject(projectId)!;
    this.eventBus.emit({ type: 'project:updated', payload: updated });
    return updated;
  }

  deleteProject(projectId: string): boolean {
    const res = this.db.delete(projects).where(eq(projects.id, projectId)).run();
    if (res.changes > 0) {
      this.eventBus.emit({ type: 'project:deleted', payload: { projectId } });
      return true;
    }
    return false;
  }

  cloneProject(sourceProjectId: string, options?: { name?: string }): ProjectDto | null {
    const source = this.db.select().from(projects).where(eq(projects.id, sourceProjectId)).get();
    if (!source) return null;

    const newId = crypto.randomUUID();
    const now = new Date().toISOString();
    const cloneName = options?.name?.trim() || `${source.name} (Kopie)`;

    this.db
      .insert(projects)
      .values({
        id: newId,
        name: cloneName,
        description: source.description,
        icon: source.icon,
        pinned: false,
        defaultEngine: source.defaultEngine,
        defaultModel: source.defaultModel,
        defaultEffort: source.defaultEffort,
        permissionProfile: source.permissionProfile,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const sourceTargets = this.db
      .select()
      .from(projectTargets)
      .where(eq(projectTargets.projectId, sourceProjectId))
      .all();

    for (const t of sourceTargets) {
      this.db
        .insert(projectTargets)
        .values({
          id: crypto.randomUUID(),
          projectId: newId,
          label: t.label,
          kind: t.kind,
          path: t.path,
          repoSlug: t.repoSlug,
          isDefault: t.isDefault,
          createdAt: now,
        })
        .run();
    }

    const cloned = this.getProject(newId)!;
    this.eventBus.emit({ type: 'project:updated', payload: cloned });
    return cloned;
  }

  addTarget(projectId: string, input: CreateTargetInput): ProjectTargetDto | null {
    const existingProject = this.db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!existingProject) return null;

    const existingTargets = this.db
      .select()
      .from(projectTargets)
      .where(eq(projectTargets.projectId, projectId))
      .all();

    const isDefault = input.isDefault || existingTargets.length === 0;
    if (isDefault) {
      this.db
        .update(projectTargets)
        .set({ isDefault: false })
        .where(eq(projectTargets.projectId, projectId))
        .run();
    }

    let resolvedPath = input.path.trim();
    let repoSlug = input.repoSlug?.trim() || null;
    let kind = input.kind;

    if (kind === 'local_folder' || kind === 'git_repo') {
      const inspected = inspectLocalPath(resolvedPath);
      resolvedPath = inspected.normalizedPath;
      if (inspected.isGitRepo) {
        kind = 'git_repo';
        if (!repoSlug && inspected.detectedRepoSlug) {
          repoSlug = inspected.detectedRepoSlug;
        }
      }
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .insert(projectTargets)
      .values({
        id,
        projectId,
        label: input.label,
        kind,
        path: resolvedPath,
        repoSlug,
        isDefault,
        createdAt: now,
      })
      .run();

    this.db.update(projects).set({ updatedAt: now }).where(eq(projects.id, projectId)).run();

    const project = this.getProject(projectId)!;
    this.eventBus.emit({ type: 'project:updated', payload: project });

    const createdRow = this.db
      .select()
      .from(projectTargets)
      .where(eq(projectTargets.id, id))
      .get()!;
    return this.hydrateTarget(createdRow);
  }

  removeTarget(projectId: string, targetId: string): boolean {
    const res = this.db
      .delete(projectTargets)
      .where(eq(projectTargets.id, targetId))
      .run();

    if (res.changes > 0) {
      const project = this.getProject(projectId);
      if (project) {
        this.eventBus.emit({ type: 'project:updated', payload: project });
      }
      return true;
    }
    return false;
  }

  emitProjectUpdated(projectId: string): void {
    const project = this.getProject(projectId);
    if (project) {
      this.eventBus.emit({ type: 'project:updated', payload: project });
    }
  }
}
