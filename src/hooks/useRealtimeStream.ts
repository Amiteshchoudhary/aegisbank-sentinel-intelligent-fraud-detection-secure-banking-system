import { useEffect, useRef, useState } from 'react';
import { getAuthToken } from '../api';
import type { LiveWsEvent } from '../types';

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export function useRealtimeStream(
  enabled: boolean,
  onEvent: (event: LiveWsEvent) => void
): { status: WsConnectionStatus; lastEventAt: string | null } {
  const [status, setStatus] = useState<WsConnectionStatus>('disconnected');
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setStatus('disconnected');
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      const token = getAuthToken();
      if (!token) {
        setStatus('disconnected');
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;

      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (disposed || !ws) return;
        // Authenticate via first message frame so Bearer token never appears in URLs
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (ev) => {
        if (disposed) return;
        try {
          const parsed = JSON.parse(String(ev.data)) as LiveWsEvent;
          if (parsed.type === 'ws:authenticated') {
            attempt = 0;
            setStatus('connected');
            setLastEventAt(parsed.timestamp);
            return;
          }
          setLastEventAt(parsed.timestamp || new Date().toISOString());
          onEventRef.current(parsed);
        } catch {
          // Ignore malformed event frames
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        scheduleReconnect();
      };

      ws.onerror = () => {
        if (disposed) return;
        try {
          ws?.close();
        } catch {
          // ignore
        }
      };
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      attempt += 1;
      setStatus('reconnecting');
      const delayMs = Math.min(12_000, 1200 * Math.pow(1.6, Math.min(attempt, 5)));
      reconnectTimer = window.setTimeout(connect, delayMs);
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      }
    };
  }, [enabled]);

  return { status, lastEventAt };
}
