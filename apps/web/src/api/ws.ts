import { useEffect, useRef, useState } from 'react';
import type { ServerWsEvent } from '@forgedesk/shared';

export type WsConnectionState = 'connecting' | 'connected' | 'disconnected';

export function useDaemonWebSocket(onEvent: (event: ServerWsEvent) => void): WsConnectionState {
  const [state, setState] = useState<WsConnectionState>('connecting');
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (!active) return;
      setState('connecting');

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (!active) return;
        setState('connected');
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send('ping');
          }
        }, 25_000);
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as ServerWsEvent;
          if (parsed && typeof parsed === 'object' && 'type' in parsed) {
            handlerRef.current(parsed);
          }
        } catch {
          // Ignore malformed or pong frames
        }
      };

      ws.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!active) return;
        setState('disconnected');
        reconnectTimer = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      ws?.close();
    };
  }, []);

  return state;
}
