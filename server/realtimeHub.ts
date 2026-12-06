import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { db, hashToken } from './database.ts';
import type { LiveWsEvent, UserRole } from '../src/types.ts';

interface AuthenticatedClient {
  ws: WebSocket;
  userId: number;
  role: UserRole;
  isAlive: boolean;
}

const clients = new Set<AuthenticatedClient>();
let wssInstance: WebSocketServer | null = null;

export function attachWebSocketHub(httpServer: HttpServer): void {
  if (wssInstance) return;

  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  wssInstance = wss;

  wss.on('connection', (ws: WebSocket) => {
    let authedClient: AuthenticatedClient | null = null;

    // Require auth frame within 10 seconds
    const authTimer = setTimeout(() => {
      if (!authedClient && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 10_000);

    ws.on('pong', () => {
      if (authedClient) authedClient.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string' && msg.token.trim().length > 0) {
          const tokenHash = hashToken(msg.token.trim());
          const sessionRow = db
            .prepare(
              `SELECT u.id, u.role FROM Sessions s
               JOIN Users u ON u.id = s.user_id
               WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
            )
            .get(tokenHash) as { id: number; role: UserRole } | undefined;

          if (!sessionRow) {
            ws.close(4003, 'Invalid or expired session token');
            return;
          }

          clearTimeout(authTimer);
          if (authedClient) clients.delete(authedClient);
          authedClient = {
            ws,
            userId: Number(sessionRow.id),
            role: sessionRow.role,
            isAlive: true,
          };
          clients.add(authedClient);

          const ack: LiveWsEvent = {
            type: 'ws:authenticated',
            timestamp: new Date().toISOString(),
            payload: { userId: authedClient.userId, role: authedClient.role },
          };
          ws.send(JSON.stringify(ack));
        } else if (msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
          }
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      if (authedClient) {
        clients.delete(authedClient);
        authedClient = null;
      }
    });

    ws.on('error', () => {
      clearTimeout(authTimer);
      if (authedClient) {
        clients.delete(authedClient);
        authedClient = null;
      }
    });
  });

  // Heartbeat sweep every 30s to clean up dead sockets
  const interval = setInterval(() => {
    for (const client of clients) {
      if (!client.isAlive) {
        clients.delete(client);
        client.ws.terminate();
        continue;
      }
      client.isAlive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      }
    }
  }, 30_000);

  wss.on('close', () => {
    clearInterval(interval);
    clients.clear();
  });
}

export function broadcastToUserAndAdmins(targetUserId: number, event: LiveWsEvent): void {
  const encoded = JSON.stringify(event);
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.role === 'ADMIN' || client.userId === targetUserId) {
      try {
        client.ws.send(encoded);
      } catch {
        // Ignore send errors on closing sockets
      }
    }
  }
}

export function broadcastToAllAuthenticated(event: LiveWsEvent): void {
  const encoded = JSON.stringify(event);
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    try {
      client.ws.send(encoded);
    } catch {
      // Ignore send errors
    }
  }
}

export function getActiveWsClientCount(): number {
  return clients.size;
}
