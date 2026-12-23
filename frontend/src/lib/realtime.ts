import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../store/auth.store';
import { api } from './api';

interface RealtimePayload {
  topic: 'tasks.changed' | 'projects.changed' | 'sheets.changed' | 'notifications.changed' | 'chat.changed' | 'worklogs.changed';
  projectId?: number;
  taskId?: number;
  sheetId?: number;
  actorId?: number;
}

/**
 * Subscribes to the backend SSE stream (`/api/events/stream`) and invalidates
 * relevant React Query caches when teammates make changes.
 */
export function useRealtimeSync() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!accessToken || typeof EventSource === 'undefined') return;

    const base = (api.defaults.baseURL || '/api').replace(/\/$/, '');
    const url = `${base}/events/stream?token=${encodeURIComponent(accessToken)}`;
    const es = new EventSource(url);

    const onUpdate = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as RealtimePayload;
        if (data.actorId && currentUserId && data.actorId === currentUserId) return;

        switch (data.topic) {
          case 'tasks.changed':
            void queryClient.invalidateQueries({ queryKey: ['team-board'] });
            void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
            if (data.projectId) {
              void queryClient.invalidateQueries({ queryKey: ['project-tasks', data.projectId] });
              void queryClient.invalidateQueries({ queryKey: ['project', data.projectId] });
            }
            if (data.taskId) {
              void queryClient.invalidateQueries({ queryKey: ['task', data.taskId] });
            }
            break;
          case 'projects.changed':
            void queryClient.invalidateQueries({ queryKey: ['projects'] });
            void queryClient.invalidateQueries({ queryKey: ['project-finance'] });
            if (data.projectId) void queryClient.invalidateQueries({ queryKey: ['project', data.projectId] });
            break;
          case 'sheets.changed':
            if (data.projectId) {
              void queryClient.invalidateQueries({ queryKey: ['project-sheets', data.projectId] });
              void queryClient.invalidateQueries({ queryKey: ['project', data.projectId] });
              if (data.sheetId) {
                void queryClient.invalidateQueries({ queryKey: ['project-sheet-comments', data.projectId, data.sheetId] });
              }
            }
            break;
          case 'notifications.changed':
            void queryClient.invalidateQueries({ queryKey: ['notifications'] });
            break;
          case 'chat.changed':
            void queryClient.invalidateQueries({ queryKey: ['daily-updates'] });
            void queryClient.invalidateQueries({ queryKey: ['daily-updates-status'] });
            break;
          case 'worklogs.changed':
            void queryClient.invalidateQueries({ queryKey: ['work-logs'] });
            if (data.projectId) void queryClient.invalidateQueries({ queryKey: ['project-finance', data.projectId] });
            if (data.projectId) void queryClient.invalidateQueries({ queryKey: ['project-hours', data.projectId] });
            break;
        }
      } catch {
        // ignore malformed frames
      }
    };

    es.addEventListener('update', onUpdate);
    return () => {
      es.removeEventListener('update', onUpdate);
      es.close();
    };
  }, [accessToken, currentUserId, queryClient]);
}
