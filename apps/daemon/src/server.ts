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
import { EventBus } from './orchestrator/event-bus.js';
import { ProjectService } from './orchestrator/project-service.js';
import { ThreadManager } from './orchestrator/thread-manager.js';
import { LocalKeyStore } from './security/keystore.js';
import { SettingsService } from './security/settings.js';

export interface DaemonServerContext {
  app: FastifyInstance;
  config: DaemonConfig;
  dbHandle: DatabaseHandle;
  keyStore: LocalKeyStore;
  settingsService: SettingsService;
  costTracker: CostTracker;
  engineRegistry: EngineRegistry;
  modelCatalog: ModelCatalogService;
  eventBus: EventBus;
  projectService: ProjectService;
  threadManager: ThreadManager;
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

  if (options?.adapters && options.adapters.length > 0) {
    for (const adapter of options.adapters) {
      engineRegistry.register(adapter);
    }
  } else {
    engineRegistry.register(new ClaudeAgentAdapter(keyStore));
  }

  const projectService = new ProjectService(dbHandle.db, eventBus);
  const threadManager = new ThreadManager(
    dbHandle.db,
    projectService,
    engineRegistry,
    costTracker,
    eventBus,
  );

  const app = Fastify({
    logger: options?.logger ?? false,
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(websocket);

  registerApiRoutes(app, {
    projectService,
    threadManager,
    costTracker,
    settingsService,
    engineRegistry,
    modelCatalog,
    eventBus,
  });
  registerWebSocketRoutes(app, eventBus);

  const close = async () => {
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
    eventBus,
    projectService,
    threadManager,
    close,
  };
}
