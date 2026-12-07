import { prisma } from '../lib/prisma';
import { cache, CacheKeys, CacheTTL } from './cache.service';
import { toAuthUser, toUserDTO, userAuthSelect, userDetailSelect, type UserDTO } from './dto';
import type { AuthUser } from '../types/auth';

/** Cached user lookup used by the auth middleware on every request. */
export async function getAuthUser(userId: number): Promise<AuthUser | null> {
  return cache.getOrSet<AuthUser | null>(CacheKeys.user(userId), CacheTTL.user, async () => {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: userAuthSelect });
    return user ? toAuthUser(user) : null;
  });
}

/** Cached directory of all users (boards directory / assignee pickers). */
export async function listUsers(): Promise<UserDTO[]> {
  return cache.getOrSet<UserDTO[]>(CacheKeys.usersAll(), CacheTTL.users, async () => {
    const users = await prisma.user.findMany({
      select: userDetailSelect,
      orderBy: [{ department: 'asc' }, { name: 'asc' }],
    });
    return users.map(toUserDTO);
  });
}

export async function getUserById(userId: number): Promise<UserDTO | null> {
  const users = await listUsers();
  return users.find((user) => user.id === userId) ?? null;
}
