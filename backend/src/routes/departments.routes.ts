import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { requireAdmin } from '../middleware/auth';
import { idParam, nameSchema } from '../validation/schemas';
import { conflict, notFound } from '../utils/errors';
import { cache, CacheKeys, CacheTTL } from '../services/cache.service';
import { invalidate } from '../services/invalidation';

const router = Router();

interface DepartmentDTO {
  id: number;
  name: string;
  userCount: number;
  designations: Array<{ id: number; name: string; userCount: number }>;
}

async function loadDepartments(): Promise<DepartmentDTO[]> {
  return cache.getOrSet(CacheKeys.departments(), CacheTTL.departments, async () => {
    const [departments, usage] = await Promise.all([
      prisma.department.findMany({ include: { designations: { orderBy: { name: 'asc' } } }, orderBy: { name: 'asc' } }),
      prisma.user.groupBy({ by: ['department', 'designation'], _count: { _all: true } }),
    ]);
    return departments.map((department) => {
      const rows = usage.filter((row) => row.department === department.name);
      return {
        id: department.id,
        name: department.name,
        userCount: rows.reduce((sum, row) => sum + row._count._all, 0),
        designations: department.designations.map((designation) => ({
          id: designation.id,
          name: designation.name,
          userCount: rows.filter((row) => row.designation === designation.name).reduce((sum, row) => sum + row._count._all, 0),
        })),
      };
    });
  });
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ departments: await loadDepartments() });
  }),
);

router.post(
  '/',
  requireAdmin,
  validate({ body: nameSchema }),
  asyncHandler(async (req, res) => {
    const { name } = req.body as z.infer<typeof nameSchema>;
    const department = await prisma.department.create({ data: { name } });
    await invalidate.departments();
    res.status(201).json({ department });
  }),
);

/** Renaming a department also renames it on every user that belongs to it. */
router.patch(
  '/:id',
  requireAdmin,
  validate({ params: idParam, body: nameSchema }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const { name } = req.body as z.infer<typeof nameSchema>;
    const existing = await prisma.department.findUnique({ where: { id } });
    if (!existing) throw notFound('Department not found');

    const [department, renamedUsers] = await prisma.$transaction([
      prisma.department.update({ where: { id }, data: { name } }),
      prisma.user.updateMany({ where: { department: existing.name }, data: { department: name } }),
    ]);
    await invalidate.departments();
    if (renamedUsers.count > 0) {
      const users = await prisma.user.findMany({ where: { department: name }, select: { id: true } });
      await invalidate.users(users.map((user) => user.id));
    }
    res.json({ department });
  }),
);

router.delete(
  '/:id',
  requireAdmin,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await prisma.department.findUnique({ where: { id } });
    if (!existing) throw notFound('Department not found');
    const inUse = await prisma.user.count({ where: { department: existing.name } });
    if (inUse > 0) throw conflict(`${inUse} user(s) still belong to this department. Move them first.`);
    await prisma.department.delete({ where: { id } });
    await invalidate.departments();
    res.status(204).end();
  }),
);

router.post(
  '/:id/designations',
  requireAdmin,
  validate({ params: idParam, body: nameSchema }),
  asyncHandler(async (req, res) => {
    const departmentId = Number(req.params.id);
    const { name } = req.body as z.infer<typeof nameSchema>;
    const department = await prisma.department.findUnique({ where: { id: departmentId } });
    if (!department) throw notFound('Department not found');
    const designation = await prisma.designation.create({ data: { name, departmentId } });
    await invalidate.departments();
    res.status(201).json({ designation });
  }),
);

router.patch(
  '/designations/:id',
  requireAdmin,
  validate({ params: idParam, body: nameSchema }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const { name } = req.body as z.infer<typeof nameSchema>;
    const existing = await prisma.designation.findUnique({ where: { id }, include: { department: true } });
    if (!existing) throw notFound('Designation not found');

    const [designation, renamedUsers] = await prisma.$transaction([
      prisma.designation.update({ where: { id }, data: { name } }),
      prisma.user.updateMany({
        where: { department: existing.department.name, designation: existing.name },
        data: { designation: name },
      }),
    ]);
    await invalidate.departments();
    if (renamedUsers.count > 0) {
      const users = await prisma.user.findMany({ where: { department: existing.department.name, designation: name }, select: { id: true } });
      await invalidate.users(users.map((user) => user.id));
    }
    res.json({ designation });
  }),
);

router.delete(
  '/designations/:id',
  requireAdmin,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await prisma.designation.findUnique({ where: { id }, include: { department: true } });
    if (!existing) throw notFound('Designation not found');
    const inUse = await prisma.user.count({ where: { department: existing.department.name, designation: existing.name } });
    if (inUse > 0) throw conflict(`${inUse} user(s) still hold this designation. Update them first.`);
    await prisma.designation.delete({ where: { id } });
    await invalidate.departments();
    res.status(204).end();
  }),
);

export default router;
