import type { EngineId } from '@forgedesk/shared';
import type { AgentEngineAdapter } from './types.js';

export class EngineRegistry {
  private readonly adapters = new Map<EngineId, AgentEngineAdapter>();

  register(adapter: AgentEngineAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  get(id: EngineId): AgentEngineAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) {
      throw new Error(`Engine-Adapter "${id}" ist nicht registriert.`);
    }
    return adapter;
  }

  list(): Array<{ id: EngineId; displayName: string }> {
    return Array.from(this.adapters.values()).map((a) => ({
      id: a.id,
      displayName: a.displayName,
    }));
  }
}
