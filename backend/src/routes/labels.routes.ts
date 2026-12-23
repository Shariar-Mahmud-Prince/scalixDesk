import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser } from '../middleware/auth';
import { createLabelSchema, idParam } from '../validation/schemas';
import { getAccessibleProjectIds, requireProjectAccess } from '../services/project.service';
import { forbidden, notFound } from '../utils/errors';
import { invalidate } from '../services/invalidation';

const router = Router();

/** Lists workspace-wide labels and labels for accessible projects (or filtered by ?projectId=). */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectIdParam = req.query.projectId ? Number(req.query.projectId) : null;
    const accessibleIds = [...(await getAccessibleProjectIds(user))];

    const labels = await prisma.taskLabel.findMany({
      where:
        projectIdParam && Number.isInteger(projectIdParam) && projectIdParam > 0
          ? { OR: [{ projectId: null }, { projectId: projectIdParam }] }
          : {
              OR: [{ projectId: null }, ...(accessibleIds.length > 0 ? [{ projectId: { in: accessibleIds } }] : [])],
            },
      orderBy: [{ name: 'asc' }],
    });

    res.json({
      labels: labels.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        projectId: l.projectId,
      })),
    });
  }),
);

router.post(
  '/',
  validate({ body: createLabelSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const body = req.body as z.infer<typeof createLabelSchema>;
    if (body.projectId) {
      await requireProjectAccess(body.projectId, user);
    }

    const created = await prisma.taskLabel.create({
      data: {
        name: body.name,
        color: body.color,
        projectId: body.projectId ?? null,
      },
    });

    res.status(201).json({
      label: {
        id: created.id,
        name: created.name,
        color: created.color,
        projectId: created.projectId,
      },
    });
  }),
);

router.delete(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const labelId = Number(req.params.id);
    const existing = await prisma.taskLabel.findUnique({ where: { id: labelId } });
    if (!existing) throw notFound('Label not found');

    if (existing.projectId) {
      await requireProjectAccess(existing.projectId, user);
    } else if (user.role !== 'ADMIN') {
      throw forbidden('Only administrators can delete global labels');
    }

    await prisma.taskLabel.delete({ where: { id: labelId } });
    await invalidate.projects({ affectsTaskViews: true });
    res.status(204).end();
  }),
);

export default router;
