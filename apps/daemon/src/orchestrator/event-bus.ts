import type { ServerWsEvent } from '@forgedesk/shared';

type EventListener = (event: ServerWsEvent) => void;

export class EventBus {
  private readonly listeners = new Set<EventListener>();

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: ServerWsEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Never allow a single broken WebSocket subscriber to disrupt execution
      }
    }
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }
}
