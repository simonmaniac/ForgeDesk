import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerApiRoutes } from './api/routes.js';
import { registerWebSocketRoutes } from './api/ws.js';
import { loadConfig, type DaemonConfig } from './config.js';
import { CostTracker } from './costs/tracker.js';
import { openDatabase, type DatabaseHandle } from './db/index.js';
import { ClaudeAgentAdapter } from './engines/claude.js';
import { ModelCatalogService } from './engines/model-catalog.js';
import { EngineRegistry } from './engines/registry.js';
import type { AgentEngineAdapter } from './engines/types.js';
import { CoordinatorManager } from './orchestrator/coordinator-manager.js';
import { DecisionService } from './orchestrator/decision-service.js';
import { EventBus } from './orchestrator/event-bus.js';
import { ProjectService } from './orchestrator/project-service.js';
import { ThreadManager } from './orchestrator/thread-manager.js';
import { LocalKeyStore } from './security/keystore.js';
import { SettingsService } from './security/settings.js';
import { AttachmentStore } from './workspace/attachments.js';
import { ProjectContextStore } from './workspace/context-files.js';
import { GitWorktreeManager } from './workspace/worktree.js';

export interface DaemonServerContext {
  app: FastifyInstance;
  config: DaemonConfig;
  dbHandle: DatabaseHandle;
  keyStore: LocalKeyStore;
  settingsService: SettingsService;
  costTracker: CostTracker;
  engineRegistry: EngineRegistry;
  modelCatalog: ModelCatalogService;
  contextStore: ProjectContextStore;
  attachmentStore: AttachmentStore;
  worktreeManager: GitWorktreeManager;
  eventBus: EventBus;
  projectService: ProjectService;
  decisionService: DecisionService;
  threadManager: ThreadManager;
  coordinatorManager: CoordinatorManager;
  close: () => Promise<void>;
}

export interface CreateServerOptions {
  config?: Partial<DaemonConfig>;
  adapters?: AgentEngineAdapter[];
  logger?: boolean;
}

export async function createDaemonServer(
  options?: CreateServerOptions,
): Promise<DaemonServerContext> {
  const config = loadConfig(options?.config);
  const dbHandle = openDatabase(config.dbPath);
  const keyStore = new LocalKeyStore(config.secretsPath, config.keystoreKeyPath);
  const settingsService = new SettingsService(dbHandle.db, keyStore, config.dataDir);
  const costTracker = new CostTracker(dbHandle.db, settingsService);
  const eventBus = new EventBus();
  const engineRegistry = new EngineRegistry();
  const modelCatalog = new ModelCatalogService(keyStore);
  const contextStore = new ProjectContextStore(config.dataDir);
  const attachmentStore = new AttachmentStore(config.dataDir);
  const worktreeManager = new GitWorktreeManager(config.dataDir);

  if (options?.adapters && options.adapters.length > 0) {
    for (const adapter of options.adapters) {
      engineRegistry.register(adapter);
    }
  } else {
    engineRegistry.register(new ClaudeAgentAdapter(keyStore));
  }

  const projectService = new ProjectService(dbHandle.db, eventBus);
  const decisionService = new DecisionService(dbHandle.db, projectService, eventBus);
  const threadManager = new ThreadManager(
    dbHandle.db,
    projectService,
    engineRegistry,
    costTracker,
    eventBus,
    contextStore,
    worktreeManager,
    settingsService,
    attachmentStore,
  );
  const coordinatorManager = new CoordinatorManager(
    dbHandle.db,
    projectService,
    threadManager,
    decisionService,
    contextStore,
    engineRegistry,
    costTracker,
    eventBus,
    settingsService,
    attachmentStore,
  );

  const app = Fastify({
    logger: options?.logger ?? false,
    bodyLimit: 25 * 1024 * 1024,
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(websocket);

  registerApiRoutes(app, {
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
  });
  registerWebSocketRoutes(app, eventBus);

  const close = async () => {
    await coordinatorManager.waitForAll();
    await threadManager.waitForAllTurns();
    await app.close();
    dbHandle.close();
  };

  return {
    app,
    config,
    dbHandle,
    keyStore,
    settingsService,
    costTracker,
    engineRegistry,
    modelCatalog,
    contextStore,
    attachmentStore,
    worktreeManager,
    eventBus,
    projectService,
    decisionService,
    threadManager,
    coordinatorManager,
    close,
  };
}
