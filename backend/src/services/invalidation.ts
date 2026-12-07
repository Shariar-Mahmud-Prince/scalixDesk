import { cache, CacheKeys } from './cache.service';

/**
 * Centralised cache invalidation rules. Every write path calls one of these helpers so
 * no endpoint can forget to clear a dependent key.
 */
export const invalidate = {
  /** Task created / updated / moved / deleted / reassigned / commented. */
  async tasks(params: { assigneeIds?: Array<number | null | undefined>; projectIds?: Array<number | null | undefined> }): Promise<void> {
    const assigneeIds = (params.assigneeIds ?? []).filter((id): id is number => typeof id === 'number');
    const projectIds = (params.projectIds ?? []).filter((id): id is number => typeof id === 'number');
    const keys = [...assigneeIds.map((id) => CacheKeys.board(id)), ...projectIds.map((id) => CacheKeys.projectTasks(id))];
    await cache.del(...keys);
    // Project lists embed task counts.
    if (projectIds.length > 0) {
      await cache.delPattern(CacheKeys.projectsForUserPattern());
    }
  },

  /** Project created / renamed / status changed / deleted / membership changed. */
  async projects(params: { projectIds?: number[]; affectsTaskViews?: boolean } = {}): Promise<void> {
    await cache.delPattern(CacheKeys.projectsForUserPattern());
    if (params.projectIds?.length) {
      await cache.del(...params.projectIds.map((id) => CacheKeys.projectTasks(id)));
    }
    if (params.affectsTaskViews) {
      // Project name/status is embedded in every task record on user boards.
      await cache.delPattern(CacheKeys.boardPattern());
    }
  },

  /** User created / updated / deactivated / deleted. User summaries are embedded everywhere. */
  async users(userIds: number[] = []): Promise<void> {
    await cache.del(CacheKeys.usersAll(), CacheKeys.departments(), ...userIds.map((id) => CacheKeys.user(id)));
    if (userIds.length > 0) {
      await cache.delPattern(CacheKeys.boardPattern());
      await cache.delPattern(CacheKeys.projectTasksPattern());
      await cache.delPattern(CacheKeys.projectsForUserPattern());
    }
  },

  async settings(): Promise<void> {
    await cache.del(CacheKeys.settings());
  },

  async workspaceSettings(): Promise<void> {
    await cache.del(CacheKeys.workspaceSettings(), CacheKeys.departments());
  },

  async smtpSettings(): Promise<void> {
    await cache.del(CacheKeys.smtpSettings());
  },

  async dailySettings(): Promise<void> {
    await cache.del(CacheKeys.dailySettings(), CacheKeys.workspaceSettings());
  },

  async departments(): Promise<void> {
    await cache.del(CacheKeys.departments(), CacheKeys.workspaceSettings());
  },
};
