import { prisma } from '../lib/prisma';
import { cache, CacheKeys, CacheTTL } from './cache.service';
import { invalidate } from './invalidation';

export interface WorkspaceSettingsDTO {
  workspaceName: string;
  logoUrl: string | null;
  departments: string[];
  updatedAt: string;
}

const DEFAULT_DEPARTMENTS = ['Management', 'Creative', 'Development'];

function normalizeDepartments(raw: unknown): string[] {
  if (!Array.isArray(raw)) return DEFAULT_DEPARTMENTS;
  const cleaned = [...new Set(raw.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean))];
  return cleaned.length > 0 ? cleaned : DEFAULT_DEPARTMENTS;
}

export async function getWorkspaceSettings(): Promise<WorkspaceSettingsDTO> {
  return cache.getOrSet(CacheKeys.workspaceSettings(), CacheTTL.workspaceSettings, async () => {
    const [row, dbDepts] = await Promise.all([
      prisma.workspaceSettings.findUnique({ where: { id: 1 } }),
      prisma.department.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
    ]);

    const fromTable = dbDepts.map((d) => d.name);
    const fromJson = row?.departments ? normalizeDepartments(row.departments) : [];
    const merged = [...new Set([...fromTable, ...fromJson])].sort((a, b) => a.localeCompare(b));

    if (!row) {
      const created = await prisma.workspaceSettings.create({
        data: { id: 1, workspaceName: 'ScalixDesk', departments: merged.length > 0 ? merged : DEFAULT_DEPARTMENTS },
      });
      return {
        workspaceName: created.workspaceName,
        logoUrl: created.logoUrl,
        departments: normalizeDepartments(created.departments),
        updatedAt: created.updatedAt.toISOString(),
      };
    }

    return {
      workspaceName: row.workspaceName,
      logoUrl: row.logoUrl,
      departments: merged.length > 0 ? merged : DEFAULT_DEPARTMENTS,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export async function updateWorkspaceSettings(patch: {
  workspaceName?: string;
  logoUrl?: string | null;
  departments?: string[];
}): Promise<WorkspaceSettingsDTO> {
  const current = await getWorkspaceSettings();
  const nextDepartments = patch.departments
    ? [...new Set(patch.departments.map((d) => d.trim()).filter(Boolean))]
    : undefined;

  await prisma.$transaction(async (tx) => {
    await tx.workspaceSettings.upsert({
      where: { id: 1 },
      update: {
        ...(patch.workspaceName !== undefined ? { workspaceName: patch.workspaceName } : {}),
        ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
        ...(nextDepartments !== undefined ? { departments: nextDepartments } : {}),
      },
      create: {
        id: 1,
        workspaceName: patch.workspaceName ?? current.workspaceName,
        logoUrl: patch.logoUrl !== undefined ? patch.logoUrl : current.logoUrl,
        departments: nextDepartments ?? current.departments,
      },
    });

    // Keep the normalized `departments` table in sync when departments list is updated.
    if (nextDepartments !== undefined) {
      const existing = await tx.department.findMany({ select: { id: true, name: true } });
      const existingNames = new Set(existing.map((d) => d.name));
      const desiredNames = new Set(nextDepartments);

      for (const name of desiredNames) {
        if (!existingNames.has(name)) {
          await tx.department.create({ data: { name } });
        }
      }
      for (const dept of existing) {
        if (!desiredNames.has(dept.name)) {
          const inUse = await tx.user.count({ where: { department: dept.name } });
          if (inUse === 0) {
            await tx.department.delete({ where: { id: dept.id } });
          }
        }
      }
    }
  });

  await invalidate.workspaceSettings();
  return getWorkspaceSettings();
}
