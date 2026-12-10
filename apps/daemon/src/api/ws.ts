import type { FastifyInstance } from 'fastify';
import type { ServerWsEvent } from '@forgedesk/shared';
import type { EventBus } from '../orchestrator/event-bus.js';

export function registerWebSocketRoutes(app: FastifyInstance, eventBus: EventBus): void {
  app.get('/ws', { websocket: true }, (socket) => {
    const send = (event: ServerWsEvent) => {
      if (socket.readyState === 1) {
        socket.send(JSON.stringify(event));
      }
    };

    send({
      type: 'connected',
      payload: {
        serverTime: new Date().toISOString(),
        version: '0.1.0',
      },
    });

    const unsubscribe = eventBus.subscribe(send);

    socket.on('message', (raw: Buffer | string) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (text === 'ping') {
        if (socket.readyState === 1) {
          socket.send(JSON.stringify({ type: 'pong', time: Date.now() }));
        }
      }
    });

    socket.on('close', () => {
      unsubscribe();
    });

    socket.on('error', () => {
      unsubscribe();
    });
  });
}
