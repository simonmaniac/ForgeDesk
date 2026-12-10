import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createProjectSchema,
  createTargetSchema,
  createThreadSchema,
  steerThreadSchema,
  testKeySchema,
  updateProjectSchema,
  updateSettingsSchema,
  validatePathSchema,
} from '@forgedesk/shared';
import type { CostTracker } from '../costs/tracker.js';
import type { ModelCatalogService } from '../engines/model-catalog.js';
import type { EngineRegistry } from '../engines/registry.js';
import type { EventBus } from '../orchestrator/event-bus.js';
import { inspectLocalPath, type ProjectService } from '../orchestrator/project-service.js';
import type { ThreadManager } from '../orchestrator/thread-manager.js';
import type { SettingsService } from '../security/settings.js';
import { browseDirectory, pickFolderNative } from '../workspace/fs-browser.js';
import { cloneGitHubRepo, getGitHubStatus, listGitHubRepos } from '../workspace/github.js';

export interface RouteDependencies {
  projectService: ProjectService;
  threadManager: ThreadManager;
  costTracker: CostTracker;
  settingsService: SettingsService;
  engineRegistry: EngineRegistry;
  modelCatalog: ModelCatalogService;
  eventBus: EventBus;
}

export function registerApiRoutes(app: FastifyInstance, deps: RouteDependencies): void {
  const {
    projectService,
    threadManager,
    costTracker,
    settingsService,
    engineRegistry,
    modelCatalog,
    eventBus,
  } = deps;

  app.get('/api/health', async () => {
    const settings = settingsService.getStatus();
    return {
      ok: true,
      version: '0.1.0',
      platform: process.platform,
      nodeVersion: process.version,
      anthropicKeyConfigured: settings.anthropicKeyConfigured,
      engines: engineRegistry.list(),
      wsSubscribers: eventBus.subscriberCount,
    };
  });

  app.get<{ Querystring: { refresh?: string } }>('/api/models', async (request) => {
    const forceRefresh = request.query?.refresh === '1' || request.query?.refresh === 'true';
    const { models, source } = await modelCatalog.getModels(forceRefresh);
    return {
      models,
      source,
      engines: engineRegistry.list(),
    };
  });

  app.get('/api/settings', async () => {
    return settingsService.getStatus();
  });

  app.put('/api/settings', async (request, reply) => {
    const parsed = updateSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Ungültige Einstellungen',
        details: parsed.error.issues,
      });
    }
    const updated = settingsService.update(parsed.data);
    if (parsed.data.anthropicApiKey !== undefined || parsed.data.clearAnthropicApiKey) {
      modelCatalog.invalidateCache();
    }
    eventBus.emit({
      type: 'usage:updated',
      payload: costTracker.getMonthlySummary(),
    });
    return updated;
  });

  app.post('/api/settings/test-key', async (request, reply) => {
    const parsed = testKeySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ungültige Anfrage' });
    }
    const result = await modelCatalog.testAnthropicKey(parsed.data.apiKey);
    return result;
  });

  app.get('/api/usage', async () => {
    return costTracker.getMonthlySummary();
  });

  app.post('/api/fs/validate', async (request, reply) => {
    const parsed = validatePathSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Pfad darf nicht leer sein',
        details: parsed.error.issues,
      });
    }
    return inspectLocalPath(parsed.data.path);
  });

  app.get<{ Querystring: { path?: string } }>('/api/fs/browse', async (request) => {
    return browseDirectory(request.query?.path);
  });

  app.post('/api/fs/pick-folder', async (request) => {
    const body = (request.body ?? {}) as { initialDir?: string };
    return pickFolderNative(body.initialDir);
  });

  app.get('/api/github/status', async () => {
    return getGitHubStatus();
  });

  app.get<{ Querystring: { search?: string } }>('/api/github/repos', async (request, reply) => {
    try {
      const repos = await listGitHubRepos(request.query?.search);
      return { repos };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({
        error: `GitHub-Repos konnten nicht geladen werden: ${message}`,
      });
    }
  });

  app.post('/api/github/clone', async (request, reply) => {
    const schema = z.object({
      repoSlug: z.string().trim().min(3),
      baseDir: z.string().trim().min(1),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Bitte Repository und lokalen Zielordner angeben.' });
    }
    try {
      const res = await cloneGitHubRepo(parsed.data);
      return res;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({ error: message });
    }
  });

  // Projects
  app.get('/api/projects', async () => {
    return { projects: projectService.listProjects() };
  });

  app.post('/api/projects', async (request, reply) => {
    const parsed = createProjectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? 'Ungültige Projektdaten',
        details: parsed.error.issues,
      });
    }
    const created = projectService.createProject(parsed.data);
    return reply.code(201).send(created);
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const project = projectService.getProject(request.params.id);
    if (!project) {
      return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    }
    return project;
  });

  app.patch<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const parsed = updateProjectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? 'Ungültige Projektdaten',
        details: parsed.error.issues,
      });
    }
    const updated = projectService.updateProject(request.params.id, parsed.data);
    if (!updated) {
      return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    }
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const deleted = projectService.deleteProject(request.params.id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    }
    return { ok: true };
  });

  // Project targets
  app.post<{ Params: { id: string } }>('/api/projects/:id/targets', async (request, reply) => {
    const parsed = createTargetSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? 'Ungültiges Ziel',
        details: parsed.error.issues,
      });
    }
    const target = projectService.addTarget(request.params.id, parsed.data);
    if (!target) {
      return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    }
    return reply.code(201).send(target);
  });

  app.delete<{ Params: { id: string; targetId: string } }>(
    '/api/projects/:id/targets/:targetId',
    async (request, reply) => {
      const removed = projectService.removeTarget(request.params.id, request.params.targetId);
      if (!removed) {
        return reply.code(404).send({ error: 'Ziel nicht gefunden' });
      }
      return { ok: true };
    },
  );

  // Threads
  app.get<{ Params: { id: string } }>('/api/projects/:id/threads', async (request, reply) => {
    const project = projectService.getProject(request.params.id);
    if (!project) {
      return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    }
    return { threads: threadManager.listProjectThreads(request.params.id) };
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/threads', async (request, reply) => {
    const parsed = createThreadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? 'Ungültige Thread-Daten',
        details: parsed.error.issues,
      });
    }
    try {
      const created = threadManager.createAndStartThread(request.params.id, parsed.data);
      return reply.code(201).send(created);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({ error: message });
    }
  });

  app.get<{ Params: { threadId: string } }>('/api/threads/:threadId', async (request, reply) => {
    const thread = threadManager.getThread(request.params.threadId);
    if (!thread) {
      return reply.code(404).send({ error: 'Thread nicht gefunden' });
    }
    return thread;
  });

  app.get<{ Params: { threadId: string } }>(
    '/api/threads/:threadId/events',
    async (request, reply) => {
      const thread = threadManager.getThread(request.params.threadId);
      if (!thread) {
        return reply.code(404).send({ error: 'Thread nicht gefunden' });
      }
      return { events: threadManager.getThreadEvents(request.params.threadId) };
    },
  );

  app.post<{ Params: { threadId: string } }>(
    '/api/threads/:threadId/steer',
    async (request, reply) => {
      const parsed = steerThreadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message ?? 'Ungültige Steuerungsnachricht',
          details: parsed.error.issues,
        });
      }
      try {
        const updated = threadManager.steerThread(request.params.threadId, parsed.data);
        return updated;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const statusCode = message.includes('läuft aktuell noch') ? 409 : 400;
        return reply.code(statusCode).send({ error: message });
      }
    },
  );

  app.post<{ Params: { threadId: string } }>(
    '/api/threads/:threadId/abort',
    async (request, reply) => {
      const thread = threadManager.getThread(request.params.threadId);
      if (!thread) {
        return reply.code(404).send({ error: 'Thread nicht gefunden' });
      }
      const aborted = threadManager.abortThread(request.params.threadId);
      return { ok: true, aborted };
    },
  );

  app.delete<{ Params: { threadId: string } }>(
    '/api/threads/:threadId',
    async (request, reply) => {
      const deleted = threadManager.deleteThread(request.params.threadId);
      if (!deleted) {
        return reply.code(404).send({ error: 'Thread nicht gefunden' });
      }
      return { ok: true };
    },
  );
}
