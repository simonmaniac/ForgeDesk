import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  icon: text('icon').notNull().default('folder'),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  defaultEngine: text('default_engine').notNull().default('claude'),
  defaultModel: text('default_model').notNull().default('sonnet'),
  defaultEffort: text('default_effort').notNull().default('medium'),
  permissionProfile: text('permission_profile').notNull().default('confirm_destructive'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const projectTargets = sqliteTable('project_targets', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  kind: text('kind').notNull().default('local_folder'),
  path: text('path').notNull(),
  repoSlug: text('repo_slug'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const threads = sqliteTable('threads', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  targetId: text('target_id').references(() => projectTargets.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  status: text('status').notNull().default('queued'),
  statusSummary: text('status_summary'),
  workspaceMode: text('workspace_mode').notNull().default('direct_folder'),
  workingDirectory: text('working_directory'),
  engine: text('engine').notNull().default('claude'),
  model: text('model').notNull().default('sonnet'),
  effort: text('effort').notNull().default('medium'),
  externalSessionId: text('external_session_id'),
  branchName: text('branch_name'),
  worktreePath: text('worktree_path'),
  prUrl: text('pr_url'),
  prNumber: integer('pr_number'),
  totalCostUsd: real('total_cost_usd').notNull().default(0),
  totalInputTokens: integer('total_input_tokens').notNull().default(0),
  totalOutputTokens: integer('total_output_tokens').notNull().default(0),
  totalCacheReadTokens: integer('total_cache_read_tokens').notNull().default(0),
  totalCacheWriteTokens: integer('total_cache_write_tokens').notNull().default(0),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const threadEvents = sqliteTable('thread_events', {
  id: text('id').primaryKey(),
  threadId: text('thread_id')
    .notNull()
    .references(() => threads.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  type: text('type').notNull(),
  title: text('title'),
  content: text('content').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
});

export const coordinatorSessions = sqliteTable('coordinator_sessions', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .unique()
    .references(() => projects.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('idle'),
  model: text('model').notNull().default('sonnet'),
  effort: text('effort').notNull().default('medium'),
  externalSessionId: text('external_session_id'),
  totalCostUsd: real('total_cost_usd').notNull().default(0),
  totalInputTokens: integer('total_input_tokens').notNull().default(0),
  totalOutputTokens: integer('total_output_tokens').notNull().default(0),
  totalCacheReadTokens: integer('total_cache_read_tokens').notNull().default(0),
  totalCacheWriteTokens: integer('total_cache_write_tokens').notNull().default(0),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const coordinatorEvents = sqliteTable('coordinator_events', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  type: text('type').notNull(),
  title: text('title'),
  content: text('content').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
});

export const decisionCards = sqliteTable('decision_cards', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  threadId: text('thread_id').references(() => threads.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  optionsJson: text('options_json').notNull(),
  allowFreeText: integer('allow_free_text', { mode: 'boolean' }).notNull().default(true),
  status: text('status').notNull().default('pending'),
  selectedKey: text('selected_key'),
  freeTextAnswer: text('free_text_answer'),
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at'),
});

export const usageLogs = sqliteTable('usage_logs', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  threadId: text('thread_id').references(() => threads.id, { onDelete: 'set null' }),
  provider: text('provider').notNull().default('anthropic'),
  model: text('model').notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
  cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
  costUsd: real('cost_usd').notNull().default(0),
  numTurns: integer('num_turns').notNull().default(1),
  monthKey: text('month_key').notNull(),
  createdAt: text('created_at').notNull(),
});

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});
