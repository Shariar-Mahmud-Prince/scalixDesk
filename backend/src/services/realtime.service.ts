import type { Response } from 'express';

export type RealtimeTopic =
  | 'tasks.changed'
  | 'projects.changed'
  | 'sheets.changed'
  | 'notifications.changed'
  | 'chat.changed'
  | 'worklogs.changed';

export interface RealtimeEvent {
  topic: RealtimeTopic;
  projectId?: number;
  taskId?: number;
  sheetId?: number;
  actorId?: number;
  at: string;
}

interface ClientConnection {
  id: string;
  userId: number;
  res: Response;
}

/**
 * Lightweight Server-Sent Events (SSE) broadcaster.
 * Clients subscribe via `GET /api/events/stream` and invalidate React Query caches
 * when relevant topics arrive, giving teammates live updates without polling overhead.
 */
class RealtimeService {
  private readonly clients = new Map<string, ClientConnection>();
  private counter = 0;

  subscribe(userId: number, res: Response): () => void {
    this.counter += 1;
    const id = `sse_${Date.now()}_${this.counter}`;
    this.clients.set(id, { id, userId, res });

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, at: new Date().toISOString() })}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        this.unsubscribe(id);
      }
    }, 25_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      this.unsubscribe(id);
    };

    res.on('close', cleanup);
    return cleanup;
  }

  private unsubscribe(id: string) {
    this.clients.delete(id);
  }

  /** Broadcasts an invalidation event to all connected clients (optionally scoped to userIds). */
  emit(
    topic: RealtimeTopic,
    payload: { projectId?: number; taskId?: number; sheetId?: number; actorId?: number; targetUserIds?: number[] } = {},
  ): void {
    if (this.clients.size === 0) return;
    const event: RealtimeEvent = {
      topic,
      projectId: payload.projectId,
      taskId: payload.taskId,
      sheetId: payload.sheetId,
      actorId: payload.actorId,
      at: new Date().toISOString(),
    };
    const frame = `event: update\ndata: ${JSON.stringify(event)}\n\n`;
    const targetSet = payload.targetUserIds ? new Set(payload.targetUserIds) : null;

    for (const client of this.clients.values()) {
      if (targetSet && !targetSet.has(client.userId)) continue;
      try {
        client.res.write(frame);
      } catch {
        this.clients.delete(client.id);
      }
    }
  }

  connectedCount(): number {
    return this.clients.size;
  }
}

export const realtime = new RealtimeService();
