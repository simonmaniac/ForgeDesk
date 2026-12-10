import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  cloneProjectSchema,
  coordinatorMessageSchema,
  createProjectSchema,
  createTargetSchema,
  createThreadSchema,
  resolveDecisionSchema,
  steerThreadSchema,
  testKeySchema,
  updateContextFileSchema,
  updateProjectSchema,
  updateSettingsSchema,
  updateThreadSchema,
  uploadAttachmentSchema,
  validatePathSchema,
} from '@forgedesk/shared';
import type { CostTracker } from '../costs/tracker.js';
import type { ModelCatalogService } from '../engines/model-catalog.js';
import type { EngineRegistry } from '../engines/registry.js';
import type { CoordinatorManager } from '../orchestrator/coordinator-manager.js';
import type { DecisionService } from '../orchestrator/decision-service.js';
import type { EventBus } from '../orchestrator/event-bus.js';
import { inspectLocalPath, type ProjectService } from '../orchestrator/project-service.js';
import type { ThreadManager } from '../orchestrator/thread-manager.js';
import type { SettingsService } from '../security/settings.js';
import type { AttachmentStore } from '../workspace/attachments.js';
import type { ProjectContextStore } from '../workspace/context-files.js';
import { browseDirectory, pickFolderNative } from '../workspace/fs-browser.js';
import { cloneGitHubRepo, getGitHubStatus, listGitHubRepos } from '../workspace/github.js';

export interface RouteDependencies {
  projectService: ProjectService;
  threadManager: ThreadManager;
  coordinatorManager: CoordinatorManager;
  decisionService: DecisionService;
  contextStore: ProjectContextStore;
  attachmentStore: AttachmentStore;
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
    coordinatorManager,
    decisionService,
    contextStore,
    attachmentStore,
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
      version: '0.2.0',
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
    return modelCatalog.testAnthropicKey(parsed.data.apiKey);
  });

  app.get('/api/usage', async () => {
    return costTracker.getMonthlySummary();
  });

  app.get('/api/usage/logs', async () => {
    return { logs: costTracker.listRecentLogs(60) };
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
      return await cloneGitHubRepo(parsed.data);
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

  app.post<{ Params: { id: string } }>('/api/projects/:id/clone', async (request, reply) => {
    const parsed = cloneProjectSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? 'Ungültige Kopier-Optionen',
        details: parsed.error.issues,
      });
    }

    const cloned = projectService.cloneProject(request.params.id, { name: parsed.data.name });
    if (!cloned) {
      return reply.code(404).send({ error: 'Quellprojekt nicht gefunden' });
    }

    const sourceContext = contextStore.readAll(request.params.id);
    if (parsed.data.includeInstructions) {
      contextStore.writeInstructions(cloned.id, sourceContext.instructions);
    }
    if (parsed.data.includeMemory) {
      contextStore.writeMemory(cloned.id, sourceContext.memory);
    }

    return reply.code(201).send(cloned);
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

  // Project Context Files (INSTRUCTIONS.md & MEMORY.md)
  app.get<{ Params: { id: string } }>('/api/projects/:id/context', async (request, reply) => {
    const project = projectService.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    return contextStore.readAll(request.params.id);
  });

  app.put<{ Params: { id: string } }>(
    '/api/projects/:id/context/instructions',
    async (request, reply) => {
      const project = projectService.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
      const parsed = updateContextFileSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'Ungültiger Inhalt' });
      return contextStore.writeInstructions(request.params.id, parsed.data.content);
    },
  );

  app.put<{ Params: { id: string } }>(
    '/api/projects/:id/context/memory',
    async (request, reply) => {
      const project = projectService.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
      const parsed = updateContextFileSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'Ungültiger Inhalt' });
      return contextStore.writeMemory(request.params.id, parsed.data.content);
    },
  );

  // Project Attachments (Screenshots & Files)
  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/attachments',
    async (request, reply) => {
      const project = projectService.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
      const parsed = uploadAttachmentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message ?? 'Ungültiger Datei-Upload',
        });
      }
      try {
        const saved = attachmentStore.saveBase64(request.params.id, parsed.data);
        return reply.code(201).send(saved);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Datei konnte nicht gespeichert werden.',
        });
      }
    },
  );

  app.get<{ Params: { projectId: string; storedName: string } }>(
    '/api/attachments/:projectId/:storedName',
    async (request, reply) => {
      const resolved = attachmentStore.resolveAttachmentFile(
        request.params.projectId,
        request.params.storedName,
      );
      if (!resolved) {
        return reply.code(404).send({ error: 'Anhang nicht gefunden' });
      }
      reply.header('Content-Type', resolved.mimeType);
      reply.header('Cache-Control', 'private, max-age=86400');
      return reply.send(fs.createReadStream(resolved.filePath));
    },
  );

  // Coordinator Chat
  app.get<{ Params: { id: string } }>('/api/projects/:id/coordinator', async (request, reply) => {
    const project = projectService.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    const session = coordinatorManager.getOrCreateSession(request.params.id);
    const events = coordinatorManager.getEvents(request.params.id);
    return { session, events };
  });

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/coordinator/message',
    async (request, reply) => {
      const parsed = coordinatorMessageSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message ?? 'Ungültige Nachricht',
        });
      }
      try {
        return coordinatorManager.sendMessage(request.params.id, parsed.data);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const statusCode = message.includes('verarbeitet gerade noch') ? 409 : 400;
        return reply.code(statusCode).send({ error: message });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/coordinator/abort',
    async (request) => {
      const aborted = coordinatorManager.abort(request.params.id);
      return { ok: true, aborted };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/coordinator/reset',
    async (request, reply) => {
      const project = projectService.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
      return coordinatorManager.resetSession(request.params.id);
    },
  );

  // Decision Cards ("Needs you")
  app.get('/api/decisions/pending', async () => {
    return { decisions: decisionService.listAllPendingDecisions() };
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/decisions', async (request, reply) => {
    const project = projectService.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    return { decisions: decisionService.listProjectDecisions(request.params.id) };
  });

  app.post<{ Params: { cardId: string } }>(
    '/api/decisions/:cardId/resolve',
    async (request, reply) => {
      const parsed = resolveDecisionSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Ungültige Antwort' });
      }
      const existing = decisionService.getCard(request.params.cardId);
      if (!existing) {
        return reply.code(404).send({ error: 'Entscheidungskarte nicht gefunden' });
      }

      const resolved = decisionService.resolveCard(request.params.cardId, parsed.data)!;

      // Build human-readable answer text to feed back into the waiting thread or coordinator
      const matchedOpt = resolved.options.find((o) => o.key === resolved.selectedKey);
      const answerSummary = resolved.freeTextAnswer
        ? resolved.freeTextAnswer
        : matchedOpt
          ? `Option ${matchedOpt.key}: ${matchedOpt.label}`
          : resolved.selectedKey || 'Bestätigt';

      const followUp = `Entscheidung zu "${resolved.title}": ${answerSummary}. Bitte fahre entsprechend fort.`;

      // Route answer automatically to the linked thread (if idle) or back to the coordinator
      try {
        if (resolved.threadId) {
          const linkedThread = threadManager.getThread(resolved.threadId);
          if (linkedThread && linkedThread.status !== 'running') {
            threadManager.steerThread(resolved.threadId, { prompt: followUp });
          }
        } else {
          const coord = coordinatorManager.getOrCreateSession(resolved.projectId);
          if (coord.status !== 'running') {
            coordinatorManager.sendMessage(resolved.projectId, { prompt: followUp });
          }
        }
      } catch {
        // Card stays resolved even if target session is momentarily busy
      }

      return resolved;
    },
  );

  app.post<{ Params: { cardId: string } }>(
    '/api/decisions/:cardId/dismiss',
    async (request, reply) => {
      const dismissed = decisionService.dismissCard(request.params.cardId);
      if (!dismissed) {
        return reply.code(404).send({ error: 'Entscheidungskarte nicht gefunden' });
      }
      return dismissed;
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

  app.patch<{ Params: { threadId: string } }>('/api/threads/:threadId', async (request, reply) => {
    const parsed = updateThreadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message ?? 'Ungültige Thread-Aktualisierung',
        details: parsed.error.issues,
      });
    }
    const existing = threadManager.getThread(request.params.threadId);
    if (!existing) {
      return reply.code(404).send({ error: 'Thread nicht gefunden' });
    }
    if (existing.status === 'running' && parsed.data.status && parsed.data.status !== 'running') {
      return reply.code(409).send({
        error: 'Laufende Threads müssen zuerst gestoppt werden, bevor ihr Status manuell geändert wird.',
      });
    }
    const updated = threadManager.updateThread(request.params.threadId, parsed.data);
    return updated;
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
        return threadManager.steerThread(request.params.threadId, parsed.data);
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
