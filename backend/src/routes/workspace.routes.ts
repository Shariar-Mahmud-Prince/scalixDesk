import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser, requireAdmin } from '../middleware/auth';
import { logoUpload, removeUploadedFile } from '../middleware/upload';
import { smtpSettingsSchema, testSmtpSchema, updateDailyUpdateSettingsSchema, updateWorkspaceSettingsSchema } from '../validation/schemas';
import { badRequest } from '../utils/errors';
import { getWorkspaceSettings, updateWorkspaceSettings } from '../services/workspace.service';
import { getPublicSmtpSettings, saveSmtpSettings, sendTestEmail } from '../services/email.service';
import { getDailyUpdateSettings, updateDailyUpdateSettings } from '../services/daily-settings.service';
import { pushService } from '../services/push.service';
import { logActivity } from '../services/activity.service';

const router = Router();

/** Authenticated users read workspace branding & departments list. */
router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ workspace: await getWorkspaceSettings() });
  }),
);

/** Admin-only update of workspace name & departments list. */
router.patch(
  '/settings',
  requireAdmin,
  validate({ body: updateWorkspaceSettingsSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof updateWorkspaceSettingsSchema>;
    const workspace = await updateWorkspaceSettings(body);
    await logActivity({
      userId: actor.id,
      action: 'settings.updated',
      entityType: 'SETTINGS',
      entityId: 1,
      metadata: body,
    });
    res.json({ workspace });
  }),
);

/** Admin-only custom workspace logo upload. */
router.post(
  '/logo',
  requireAdmin,
  logoUpload.single('logo'),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    if (!req.file) throw badRequest('No logo image uploaded');

    const prev = await getWorkspaceSettings();
    const nextLogoUrl = `/uploads/logos/${req.file.filename}`;
    const workspace = await updateWorkspaceSettings({ logoUrl: nextLogoUrl });

    if (prev.logoUrl && prev.logoUrl !== nextLogoUrl) {
      removeUploadedFile(prev.logoUrl);
    }

    await logActivity({
      userId: actor.id,
      action: 'settings.updated',
      entityType: 'SETTINGS',
      entityId: 1,
      metadata: { logoUpdated: true },
    });

    res.json({ workspace, logoUrl: nextLogoUrl });
  }),
);

/** Admin-only custom workspace logo removal. */
router.delete(
  '/logo',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const prev = await getWorkspaceSettings();
    const workspace = await updateWorkspaceSettings({ logoUrl: null });
    if (prev.logoUrl) removeUploadedFile(prev.logoUrl);

    await logActivity({
      userId: actor.id,
      action: 'settings.updated',
      entityType: 'SETTINGS',
      entityId: 1,
      metadata: { logoRemoved: true },
    });

    res.json({ workspace });
  }),
);

// ============================================================================
// Admin-Only Dynamic SMTP Settings (`/api/workspace/smtp`)
// ============================================================================

/** Never returns the raw password — returns `hasPassword: boolean`. */
router.get(
  '/smtp',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    res.json({ smtp: await getPublicSmtpSettings() });
  }),
);

router.put(
  '/smtp',
  requireAdmin,
  validate({ body: smtpSettingsSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof smtpSettingsSchema>;
    const smtp = await saveSmtpSettings(body);
    await logActivity({
      userId: actor.id,
      action: 'settings.updated',
      entityType: 'SETTINGS',
      entityId: 1,
      metadata: { smtpUpdated: true, enabled: smtp.enabled, host: smtp.host },
    });
    res.json({ smtp });
  }),
);

router.post(
  '/smtp/test',
  requireAdmin,
  validate({ body: testSmtpSchema }),
  asyncHandler(async (req, res) => {
    const { testEmail } = req.body as z.infer<typeof testSmtpSchema>;
    try {
      const result = await sendTestEmail(testEmail);
      res.json({ ok: true, message: `Test email sent successfully to ${testEmail}`, messageId: result.messageId });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unknown SMTP error';
      res.status(400).json({ error: { code: 'SMTP_ERROR', message: detail } });
    }
  }),
);

// ============================================================================
// Admin-Only Daily Updates & Mobile Push (FCM) Settings
// ============================================================================

/** Never returns raw Firebase credentials — returns `hasFirebaseConfig: boolean`. */
router.get(
  '/daily-updates-settings',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    res.json({ settings: await getDailyUpdateSettings() });
  }),
);

router.put(
  '/daily-updates-settings',
  requireAdmin,
  validate({ body: updateDailyUpdateSettingsSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof updateDailyUpdateSettingsSchema>;

    // Validate Firebase service account JSON structure if provided
    if (body.firebaseServiceAccountJson && body.firebaseServiceAccountJson.trim()) {
      try {
        const parsed = JSON.parse(body.firebaseServiceAccountJson) as Record<string, unknown>;
        if (typeof parsed.project_id !== 'string' || typeof parsed.private_key !== 'string' || typeof parsed.client_email !== 'string') {
          throw badRequest('Firebase Service Account JSON must include project_id, client_email, and private_key');
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('project_id')) throw err;
        throw badRequest('Firebase Service Account JSON is not valid JSON');
      }
    }

    const { settings, firebaseChanged } = await updateDailyUpdateSettings(body);
    if (firebaseChanged) {
      await pushService.reload();
    }

    await logActivity({
      userId: actor.id,
      action: 'settings.updated',
      entityType: 'SETTINGS',
      entityId: 1,
      metadata: {
        dailyUpdatesSettingsUpdated: true,
        reminderEnabled: settings.dailyReminderEnabled,
        autoDeleteEnabled: settings.dailyAutoDeleteEnabled,
        firebaseChanged,
      },
    });

    res.json({ settings });
  }),
);

router.post(
  '/push/test',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    try {
      const result = await pushService.sendTestPush(actor.id);
      res.json({
        ok: true,
        message: `Test push sent to ${result.sent} registered device${result.sent === 1 ? '' : 's'}`,
        ...result,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Failed to send test push notification';
      res.status(400).json({ error: { code: 'PUSH_ERROR', message: detail } });
    }
  }),
);

export default router;
