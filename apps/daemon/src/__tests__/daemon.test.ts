import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentEngineAdapter, EngineTurnCallbacks, EngineTurnRequest, EngineTurnResult } from '../engines/types.js';
import { LocalKeyStore, maskSecret } from '../security/keystore.js';
import { evaluateToolPermission } from '../security/permission-gate.js';
import { createDaemonServer, type DaemonServerContext } from '../server.js';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'forgedesk-test-'));
}

class MockClaudeAdapter implements AgentEngineAdapter {
  readonly id = 'claude' as const;
  readonly displayName = 'Mock Claude Adapter';
  public calls: EngineTurnRequest[] = [];

  async runTurn(
    request: EngineTurnRequest,
    callbacks: EngineTurnCallbacks,
  ): Promise<EngineTurnResult> {
    this.calls.push(request);
    const turnIndex = this.calls.length;
    const sessionId = request.resumeSessionId ?? 'sess-mock-001';
    callbacks.onSessionId?.(sessionId);

    callbacks.onEvent?.({
      type: 'status',
      title: 'Session initialisiert',
      content: `Modell: ${request.model}`,
    });
    callbacks.onEvent?.({
      type: 'tool_use',
      title: 'Bash',
      content: JSON.stringify({ command: 'git status' }, null, 2),
      metadata: { toolUseId: `tu-${turnIndex}`, toolName: 'Bash' },
    });
    callbacks.onEvent?.({
      type: 'tool_result',
      title: 'Tool-Ausgabe',
      content: 'On branch main\nnothing to commit',
      metadata: { toolUseId: `tu-${turnIndex}`, isError: false },
    });
    callbacks.onDelta?.(`Antwort #${turnIndex}: `, 'assistant');
    callbacks.onDelta?.(`Erledigt für "${request.prompt}"`, 'assistant');
    callbacks.onEvent?.({
      type: 'assistant_message',
      content: `Antwort #${turnIndex}: Erledigt für "${request.prompt}"`,
    });

    // Simulate Claude Agent SDK cumulative reporting across resumed turns
    return {
      sessionId,
      finalText: `Antwort #${turnIndex}: Erledigt für "${request.prompt}"`,
      usage: {
        inputTokens: turnIndex * 1000,
        outputTokens: turnIndex * 500,
        cacheReadTokens: turnIndex * 2000,
        cacheWriteTokens: 400,
        costUsd: turnIndex * 0.05,
        isCumulative: true,
      },
      durationMs: 420,
      numTurns: 1,
      isError: false,
    };
  }
}

describe('ForgeDesk Daemon Core', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it('encrypts, reads, masks, and clears Anthropic API key in LocalKeyStore', () => {
    const dir = makeTempDir();
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const secretsPath = path.join(dir, 'secrets.enc.json');
    const keyPath = path.join(dir, '.keystore.key');
    const store = new LocalKeyStore(secretsPath, keyPath);

    const prevEnv = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    cleanups.push(() => {
      if (prevEnv !== undefined) process.env.ANTHROPIC_API_KEY = prevEnv;
      else delete process.env.ANTHROPIC_API_KEY;
    });

    expect(store.resolveAnthropicApiKey().source).toBe('none');

    store.setAnthropicApiKey('sk-ant-api03-supersecretvalue9876');
    const rawFile = fs.readFileSync(secretsPath, 'utf8');
    expect(rawFile).not.toContain('supersecretvalue9876');

    const resolved = store.resolveAnthropicApiKey();
    expect(resolved.source).toBe('store');
    expect(resolved.value).toBe('sk-ant-api03-supersecretvalue9876');
    expect(resolved.masked).toBe(maskSecret('sk-ant-api03-supersecretvalue9876'));

    store.clearAnthropicApiKey();
    expect(store.resolveAnthropicApiKey().source).toBe('none');
  });

  it('evaluates PermissionGate rules for PowerShell, Hyper-V, and Git across profiles', () => {
    expect(evaluateToolPermission('read_only', 'Read', { file_path: 'a.ts' }).allowed).toBe(true);
    expect(evaluateToolPermission('read_only', 'Edit', { file_path: 'a.ts' }).allowed).toBe(false);
    expect(evaluateToolPermission('read_only', 'Bash', { command: 'Get-VM' }).allowed).toBe(true);
    expect(evaluateToolPermission('read_only', 'Bash', { command: 'Remove-VM Test' }).allowed).toBe(
      false,
    );

    expect(evaluateToolPermission('safe_auto', 'Edit', { file_path: 'a.ts' }).allowed).toBe(true);
    expect(evaluateToolPermission('safe_auto', 'Bash', { command: 'git push origin main' }).allowed).toBe(
      false,
    );

    expect(
      evaluateToolPermission('confirm_destructive', 'Bash', { command: 'git commit -m "ok"' })
        .allowed,
    ).toBe(true);
    expect(
      evaluateToolPermission('confirm_destructive', 'Bash', { command: 'Stop-VM -Name Lab -Force' })
        .allowed,
    ).toBe(false);
    expect(
      evaluateToolPermission('confirm_destructive', 'Bash', { command: 'gh pr merge 42' }).allowed,
    ).toBe(false);

    expect(
      evaluateToolPermission('full_auto', 'Bash', { command: 'Remove-VM Test' }).allowed,
    ).toBe(true);
  });

  it('creates projects, links targets, runs & resumes threads, and tracks cumulative cost deltas accurately', async () => {
    const dir = makeTempDir();
    const workspaceDir = makeTempDir();
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    cleanups.push(() => fs.rmSync(workspaceDir, { recursive: true, force: true }));

    const mockAdapter = new MockClaudeAdapter();
    const ctx: DaemonServerContext = await createDaemonServer({
      config: { dataDir: dir },
      adapters: [mockAdapter],
    });
    cleanups.push(() => ctx.close());

    // 1. Update settings
    const settingsRes = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: {
        anthropicApiKey: 'sk-ant-test-key-1234',
        monthlyBudgetUsd: 200,
      },
    });
    expect(settingsRes.statusCode).toBe(200);
    expect(settingsRes.json().anthropicKeyConfigured).toBe(true);

    // 2. Create project
    const projRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'TestLab Infrastruktur',
        description: 'Windows Hyper-V & Scripts',
        pinned: true,
      },
    });
    expect(projRes.statusCode).toBe(201);
    const project = projRes.json();

    // 3. Link local folder target
    const targetRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      payload: {
        label: 'Test Workspace',
        kind: 'local_folder',
        path: workspaceDir,
      },
    });
    expect(targetRes.statusCode).toBe(201);
    expect(targetRes.json().exists).toBe(true);

    // 4. Start thread (Turn 1)
    const threadRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/threads`,
      payload: {
        title: 'Status prüfen',
        prompt: 'Prüfe den Repo-Status',
      },
    });
    expect(threadRes.statusCode).toBe(201);
    const thread = threadRes.json();

    // Wait briefly for async mock turn to settle
    await new Promise((r) => setTimeout(r, 80));

    const t1 = (
      await ctx.app.inject({ method: 'GET', url: `/api/threads/${thread.id}` })
    ).json();
    expect(t1.status).toBe('idle');
    expect(t1.externalSessionId).toBe('sess-mock-001');
    expect(t1.totalCostUsd).toBeCloseTo(0.05, 5);

    const events1 = (
      await ctx.app.inject({ method: 'GET', url: `/api/threads/${thread.id}/events` })
    ).json().events;
    expect(events1.some((e: { type: string }) => e.type === 'tool_use')).toBe(true);
    expect(events1.some((e: { type: string }) => e.type === 'tool_result')).toBe(true);
    expect(events1.some((e: { type: string }) => e.type === 'assistant_message')).toBe(true);

    // 5. Steer thread (Turn 2 - resumes session)
    const steerRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/threads/${thread.id}/steer`,
      payload: {
        prompt: 'Und liste alle Dateien auf',
      },
    });
    expect(steerRes.statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 80));

    expect(mockAdapter.calls).toHaveLength(2);
    expect(mockAdapter.calls[1]?.resumeSessionId).toBe('sess-mock-001');

    const t2 = (
      await ctx.app.inject({ method: 'GET', url: `/api/threads/${thread.id}` })
    ).json();
    expect(t2.status).toBe('idle');
    expect(t2.statusSummary).toContain('Erledigt');
    // Cumulative total across 2 turns must be $0.10, NOT $0.15 (no double-counting!)
    expect(t2.totalCostUsd).toBeCloseTo(0.1, 5);

    // 6. Mark thread manually as Gelöst (completed) via PATCH
    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/threads/${thread.id}`,
      payload: {
        status: 'completed',
        statusSummary: 'Analyse vollständig abgeschlossen',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().status).toBe('completed');
    expect(patchRes.json().statusSummary).toBe('Analyse vollständig abgeschlossen');

    // 7. Start a thread whose response asks a question -> auto-classified as waiting_for_user
    const qThreadRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/threads`,
      payload: {
        title: 'Rückfrage-Test',
        prompt: 'Soll ich die Migration jetzt ausführen?',
      },
    });
    expect(qThreadRes.statusCode).toBe(201);
    const qThread = qThreadRes.json();
    await new Promise((r) => setTimeout(r, 80));

    const qAfter = (
      await ctx.app.inject({ method: 'GET', url: `/api/threads/${qThread.id}` })
    ).json();
    expect(qAfter.status).toBe('waiting_for_user');
    expect(qAfter.statusSummary).toContain('Soll ich');

    const usage = (await ctx.app.inject({ method: 'GET', url: '/api/usage' })).json();
    expect(usage.monthlySpentUsd).toBeCloseTo(0.25, 5);
    expect(usage.monthlyBudgetUsd).toBe(200);
    expect(usage.cacheHitRate).toBeGreaterThan(0);
  });

  it('runs coordinator chat with effort, manages decision cards, and persists INSTRUCTIONS.md & MEMORY.md', async () => {
    const dir = makeTempDir();
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const mockAdapter = new MockClaudeAdapter();
    const ctx: DaemonServerContext = await createDaemonServer({
      config: { dataDir: dir },
      adapters: [mockAdapter],
    });
    cleanups.push(() => ctx.close());

    const projRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Koordinator Test',
        defaultEffort: 'high',
      },
    });
    expect(projRes.statusCode).toBe(201);
    const project = projRes.json();
    expect(project.defaultEffort).toBe('high');

    // Update INSTRUCTIONS.md & MEMORY.md
    const instrRes = await ctx.app.inject({
      method: 'PUT',
      url: `/api/projects/${project.id}/context/instructions`,
      payload: { content: '# Regeln\nImmer TypeScript strict nutzen.' },
    });
    expect(instrRes.statusCode).toBe(200);
    expect(instrRes.json().instructions).toContain('TypeScript strict');

    // Upload a tiny PNG screenshot attachment and attach it to the Coordinator message
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=';
    const uploadRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/attachments`,
      payload: {
        fileName: 'fehler-screenshot.png',
        mimeType: 'image/png',
        base64Data: tinyPngBase64,
      },
    });
    expect(uploadRes.statusCode).toBe(201);
    const attachment = uploadRes.json();
    expect(attachment.isImage).toBe(true);
    expect(attachment.previewUrl).toContain('/api/attachments/');

    const fetchAttRes = await ctx.app.inject({
      method: 'GET',
      url: attachment.previewUrl,
    });
    expect(fetchAttRes.statusCode).toBe(200);
    expect(fetchAttRes.headers['content-type']).toBe('image/png');

    // Send Coordinator message with effort='low' + attachment
    const msgRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/coordinator/message`,
      payload: {
        prompt: 'Gibt es schon Threads im Projekt?',
        effort: 'low',
        attachments: [attachment],
      },
    });
    expect(msgRes.statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 80));

    expect(mockAdapter.calls).toHaveLength(1);
    expect(mockAdapter.calls[0]?.effort).toBe('low');
    expect(mockAdapter.calls[0]?.attachments).toHaveLength(1);
    expect(mockAdapter.calls[0]?.mcpServers).toBeDefined();
    expect(mockAdapter.calls[0]?.disallowedTools).toContain('Agent');
    expect(mockAdapter.calls[0]?.disallowedTools).toContain('Task');
    expect(mockAdapter.calls[0]?.maxTurns).toBe(8);
    expect(mockAdapter.calls[0]?.maxBudgetUsd).toBe(1.5);
    expect(mockAdapter.calls[0]?.systemContext).toContain('Antwortstil: KOMPAKT');

    const usageLogsRes = await ctx.app.inject({ method: 'GET', url: '/api/usage/logs' });
    expect(usageLogsRes.statusCode).toBe(200);
    expect(usageLogsRes.json().logs[0]?.numTurns).toBe(1);

    // Create & resolve a Decision Card
    const card = ctx.decisionService.createCard({
      projectId: project.id,
      title: 'Datenbank-Wahl',
      summary: 'Welche DB sollen wir nutzen?',
      options: [
        { key: 'A', label: 'SQLite', recommended: true },
        { key: 'B', label: 'Postgres' },
      ],
    });
    expect(card.status).toBe('pending');

    const resolveRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/decisions/${card.id}/resolve`,
      payload: { selectedKey: 'A' },
    });
    expect(resolveRes.statusCode).toBe(200);
    expect(resolveRes.json().status).toBe('resolved');
    expect(resolveRes.json().selectedKey).toBe('A');

    // Clone project cleanly (empty chat & threads, copied INSTRUCTIONS.md)
    const cloneRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/clone`,
      payload: {
        name: 'Koordinator A/B Test',
        includeInstructions: true,
        includeMemory: false,
      },
    });
    expect(cloneRes.statusCode).toBe(201);
    const cloned = cloneRes.json();
    expect(cloned.name).toBe('Koordinator A/B Test');
    expect(cloned.stats.totalThreads).toBe(0);

    const clonedCoord = (
      await ctx.app.inject({ method: 'GET', url: `/api/projects/${cloned.id}/coordinator` })
    ).json();
    expect(clonedCoord.events).toHaveLength(0);

    const clonedCtx = (
      await ctx.app.inject({ method: 'GET', url: `/api/projects/${cloned.id}/context` })
    ).json();
    expect(clonedCtx.instructions).toContain('TypeScript strict');

    // Start read_only A/B thread override on cloned project
    const abRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${cloned.id}/threads`,
      payload: {
        title: '[A/B · Sonnet] Analyse',
        prompt: 'Was fehlt noch?',
        permissionProfile: 'read_only',
        model: 'sonnet',
      },
    });
    expect(abRes.statusCode).toBe(201);
    await new Promise((r) => setTimeout(r, 80));
    expect(mockAdapter.calls[mockAdapter.calls.length - 1]?.permissionProfile).toBe('read_only');

    // Delete both projects cleanly
    await ctx.app.inject({ method: 'DELETE', url: `/api/projects/${cloned.id}` });
    const delRes = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}`,
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().ok).toBe(true);

    const listAfter = (await ctx.app.inject({ method: 'GET', url: '/api/projects' })).json();
    expect(listAfter.projects).toHaveLength(0);
  });
});
