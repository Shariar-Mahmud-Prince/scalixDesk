import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser } from '../middleware/auth';
import { userIdParam } from '../validation/schemas';
import { notFound } from '../utils/errors';
import { getUserById, listUsers } from '../services/user.service';
import { getBoardRecords, getViewerContext, presentTasks } from '../services/task.service';

const router = Router();

/**
 * Main Team Board view: returns all active team members and their Redis-cached board tasks.
 * Tasks belonging to private projects the viewer does not have access to are masked.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const viewer = currentUser(req);
    const [allUsers, viewerCtx] = await Promise.all([listUsers(), getViewerContext(viewer)]);
    const members = allUsers.filter((u) => u.isActive);

    const perBoard = await Promise.all(members.map((member) => getBoardRecords(member.id)));
    const allRecords = perBoard.flat();
    const tasks = await presentTasks(viewer, allRecords, viewerCtx);

    res.json({ members, tasks });
  }),
);

/**
 * Returns a single user's dedicated board (cached in Redis under `cache:board:user:{userId}`).
 * Any authenticated user can view any user's board; tasks inside private projects that
 * the viewer is not a member of (and not Admin/Creator/Assignee) are masked.
 */
router.get(
  '/:userId',
  validate({ params: userIdParam }),
  asyncHandler(async (req, res) => {
    const viewer = currentUser(req);
    const boardUserId = Number(req.params.userId);

    const boardOwner = await getUserById(boardUserId);
    if (!boardOwner) throw notFound('User board not found');

    const records = await getBoardRecords(boardUserId);
    const tasks = await presentTasks(viewer, records);

    res.json({ boardOwner, tasks });
  }),
);

export default router;
