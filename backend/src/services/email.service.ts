import nodemailer, { type Transporter } from 'nodemailer';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { cache, CacheKeys, CacheTTL } from './cache.service';
import { invalidate } from './invalidation';
import { getWorkspaceSettings } from './workspace.service';
import { normalizePreferences } from '../types/auth';
import type { TaskRecord, UserSummary } from './dto';
import type { TaskStatus } from '@prisma/client';
import { descriptionToPlain } from '../utils/richText';

export interface PublicSmtpSettings {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  hasPassword: boolean;
  fromName: string;
  fromEmail: string;
  updatedAt: string | null;
}

interface DecryptedSmtpConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  fromEmail: string;
}

const STATUS_LABELS: Record<TaskStatus, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  DONE: 'Done',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEmailHtml(params: {
  brandName: string;
  badgeText: string;
  heading: string;
  intro: string;
  details?: Array<{ label: string; value: string }>;
  quote?: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const detailsHtml = params.details?.length
    ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:18px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        ${params.details
          .map(
            (row) => `<tr>
              <td style="padding:10px 14px;font-size:12px;color:#64748b;font-weight:600;width:34%;border-bottom:1px solid #e2e8f0;">${escapeHtml(row.label)}</td>
              <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-weight:500;border-bottom:1px solid #e2e8f0;">${escapeHtml(row.value)}</td>
            </tr>`,
          )
          .join('')}
      </table>`
    : '';

  const quoteHtml = params.quote
    ? `<div style="margin:16px 0;padding:12px 14px;background:#f8fafc;border-left:3px solid #4f46e5;border-radius:0 8px 8px 0;font-size:13px;line-height:1.6;color:#334155;white-space:pre-wrap;">${escapeHtml(params.quote)}</div>`
    : '';

  const ctaHtml =
    params.ctaLabel && params.ctaUrl
      ? `<div style="margin-top:22px;">
          <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 20px;border-radius:8px;">${escapeHtml(params.ctaLabel)}</a>
        </div>`
      : '';

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
      <div style="padding:18px 24px;border-bottom:1px solid #f1f5f9;background:#ffffff;">
        <span style="display:inline-block;font-size:15px;font-weight:700;color:#0f172a;letter-spacing:-0.01em;">${escapeHtml(params.brandName)}</span>
        <span style="float:right;font-size:11px;font-weight:600;color:#4f46e5;background:#eef2ff;padding:3px 10px;border-radius:999px;">${escapeHtml(params.badgeText)}</span>
      </div>
      <div style="padding:24px;">
        <h1 style="margin:0 0 8px;font-size:18px;line-height:1.35;color:#0f172a;">${escapeHtml(params.heading)}</h1>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#475569;">${escapeHtml(params.intro)}</p>
        ${detailsHtml}
        ${quoteHtml}
        ${ctaHtml}
      </div>
      <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #f1f5f9;font-size:11px;color:#94a3b8;">
        Sent automatically by ${escapeHtml(params.brandName)}. You can manage email notification preferences in Settings &rarr; Notifications.
      </div>
    </div>
  </body>
</html>`;
}

function createTransporter(cfg: DecryptedSmtpConfig): Transporter {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.username || cfg.password ? { user: cfg.username, pass: cfg.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

async function getDecryptedSmtpConfig(): Promise<DecryptedSmtpConfig | null> {
  return cache.getOrSet<DecryptedSmtpConfig | null>(CacheKeys.smtpSettings(), CacheTTL.smtpSettings, async () => {
    const row = await prisma.smtpSettings.findUnique({ where: { id: 1 } });
    if (!row) return null;
    let password = '';
    if (row.passwordEncrypted) {
      try {
        password = decryptSecret(row.passwordEncrypted);
      } catch (err) {
        logger.error('Failed to decrypt stored SMTP password (check ENCRYPTION_KEY)', { message: (err as Error).message });
        return null;
      }
    }
    return {
      enabled: row.enabled,
      host: row.host,
      port: row.port,
      secure: row.secure,
      username: row.username,
      password,
      fromName: row.fromName || 'ScalixDesk',
      fromEmail: row.fromEmail,
    };
  });
}

export async function getPublicSmtpSettings(): Promise<PublicSmtpSettings> {
  const row = await prisma.smtpSettings.findUnique({ where: { id: 1 } });
  if (!row) {
    return {
      enabled: false,
      host: '',
      port: 587,
      secure: false,
      username: '',
      hasPassword: false,
      fromName: 'ScalixDesk',
      fromEmail: '',
      updatedAt: null,
    };
  }
  return {
    enabled: row.enabled,
    host: row.host,
    port: row.port,
    secure: row.secure,
    username: row.username,
    hasPassword: Boolean(row.passwordEncrypted),
    fromName: row.fromName,
    fromEmail: row.fromEmail,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function saveSmtpSettings(input: {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password?: string;
  fromName: string;
  fromEmail: string;
}): Promise<PublicSmtpSettings> {
  const existing = await prisma.smtpSettings.findUnique({ where: { id: 1 }, select: { passwordEncrypted: true } });

  // Preserve existing encrypted password when password field is omitted or blank
  const nextPasswordEncrypted =
    input.password && input.password.length > 0
      ? encryptSecret(input.password)
      : existing?.passwordEncrypted ?? null;

  await prisma.smtpSettings.upsert({
    where: { id: 1 },
    update: {
      enabled: input.enabled,
      host: input.host,
      port: input.port,
      secure: input.secure,
      username: input.username,
      passwordEncrypted: nextPasswordEncrypted,
      fromName: input.fromName,
      fromEmail: input.fromEmail,
    },
    create: {
      id: 1,
      enabled: input.enabled,
      host: input.host,
      port: input.port,
      secure: input.secure,
      username: input.username,
      passwordEncrypted: nextPasswordEncrypted,
      fromName: input.fromName,
      fromEmail: input.fromEmail,
    },
  });

  await invalidate.smtpSettings();
  return getPublicSmtpSettings();
}

export async function sendTestEmail(testEmail: string): Promise<{ ok: true; messageId: string }> {
  const cfg = await getDecryptedSmtpConfig();
  if (!cfg || !cfg.host || !cfg.fromEmail) {
    throw new Error('SMTP host and sender email must be saved before sending a test email.');
  }

  const workspace = await getWorkspaceSettings();
  const transporter = createTransporter(cfg);

  await transporter.verify();
  const info = await transporter.sendMail({
    from: `"${cfg.fromName || workspace.workspaceName}" <${cfg.fromEmail}>`,
    to: testEmail,
    subject: `[${workspace.workspaceName}] SMTP Test Email`,
    html: buildEmailHtml({
      brandName: workspace.workspaceName,
      badgeText: 'SMTP Verified',
      heading: 'Your SMTP configuration is working!',
      intro: 'This test message confirms that your workspace can authenticate and deliver email notifications.',
      details: [
        { label: 'SMTP Host', value: `${cfg.host}:${cfg.port}` },
        { label: 'Security', value: cfg.secure ? 'SSL/TLS (Direct)' : 'STARTTLS' },
        { label: 'Sender', value: `${cfg.fromName} <${cfg.fromEmail}>` },
      ],
      ctaLabel: `Open ${workspace.workspaceName}`,
      ctaUrl: env.appUrl,
    }),
  });

  return { ok: true, messageId: info.messageId };
}

async function dispatchMail(to: string, subject: string, html: string): Promise<void> {
  const cfg = await getDecryptedSmtpConfig();
  if (!cfg || !cfg.enabled || !cfg.host || !cfg.fromEmail) return;

  const transporter = createTransporter(cfg);
  await transporter.sendMail({
    from: `"${cfg.fromName || 'ScalixDesk'}" <${cfg.fromEmail}>`,
    to,
    subject,
    html,
  });
}

function fireAndForget(label: string, fn: () => Promise<void>): void {
  fn().catch((error) => {
    logger.warn(`Email notification failed (${label})`, { message: (error as Error).message });
  });
}

export const emailService = {
  /** Fire-and-forget email when a task is assigned to a user. */
  notifyTaskAssigned(task: TaskRecord, actor: UserSummary): void {
    if (task.assignedToId === actor.id) return;
    fireAndForget('task.assigned', async () => {
      const recipient = await prisma.user.findUnique({
        where: { id: task.assignedToId },
        select: { email: true, name: true, isActive: true, preferences: true },
      });
      if (!recipient || !recipient.isActive) return;
      if (!normalizePreferences(recipient.preferences).notifications.taskAssigned) return;

      const workspace = await getWorkspaceSettings();
      const link = task.projectId ? `${env.appUrl}/projects/${task.projectId}` : `${env.appUrl}/boards/${task.assignedToId}`;
      await dispatchMail(
        recipient.email,
        `[${workspace.workspaceName}] New task assigned: ${task.title}`,
        buildEmailHtml({
          brandName: workspace.workspaceName,
          badgeText: 'Task Assigned',
          heading: task.title,
          intro: `${actor.name} assigned a new task to your board.`,
          details: [
            { label: 'Assigned By', value: actor.name },
            { label: 'Priority', value: task.priority },
            { label: 'Status', value: STATUS_LABELS[task.status] },
            { label: 'Project', value: task.project?.name ?? 'Team Board' },
            ...(task.dueDate ? [{ label: 'Due Date', value: task.dueDate }] : []),
          ],
          quote: descriptionToPlain(task.description) || undefined,
          ctaLabel: 'View Task Board',
          ctaUrl: link,
        }),
      );
    });
  },

  /** Fire-and-forget email to the task creator when the assignee changes status. */
  notifyTaskStatusChanged(task: TaskRecord, actor: UserSummary, fromStatus: TaskStatus): void {
    if (task.createdById === actor.id || fromStatus === task.status) return;
    fireAndForget('task.status_changed', async () => {
      const creator = await prisma.user.findUnique({
        where: { id: task.createdById },
        select: { email: true, name: true, isActive: true, preferences: true },
      });
      if (!creator || !creator.isActive) return;
      if (!normalizePreferences(creator.preferences).notifications.statusChanged) return;

      const workspace = await getWorkspaceSettings();
      const link = task.projectId ? `${env.appUrl}/projects/${task.projectId}` : `${env.appUrl}/boards/${task.assignedToId}`;
      await dispatchMail(
        creator.email,
        `[${workspace.workspaceName}] Status updated (${STATUS_LABELS[task.status]}): ${task.title}`,
        buildEmailHtml({
          brandName: workspace.workspaceName,
          badgeText: STATUS_LABELS[task.status],
          heading: task.title,
          intro: `${actor.name} updated the status of a task you created.`,
          details: [
            { label: 'Previous Status', value: STATUS_LABELS[fromStatus] },
            { label: 'New Status', value: STATUS_LABELS[task.status] },
            { label: 'Assigned To', value: task.assignedTo.name },
            { label: 'Project', value: task.project?.name ?? 'Team Board' },
          ],
          ctaLabel: 'Open Board',
          ctaUrl: link,
        }),
      );
    });
  },

  /** Fire-and-forget email to task participants (assignee & creator, excluding comment author). */
  notifyTaskComment(task: TaskRecord, author: UserSummary, commentContent: string): void {
    const recipientIds = [...new Set([task.assignedToId, task.createdById])].filter((id) => id !== author.id);
    if (recipientIds.length === 0) return;

    fireAndForget('task.comment', async () => {
      const recipients = await prisma.user.findMany({
        where: { id: { in: recipientIds }, isActive: true },
        select: { email: true, name: true, preferences: true },
      });
      const workspace = await getWorkspaceSettings();
      const link = task.projectId ? `${env.appUrl}/projects/${task.projectId}` : `${env.appUrl}/boards/${task.assignedToId}`;

      for (const recipient of recipients) {
        if (!normalizePreferences(recipient.preferences).notifications.comments) continue;
        await dispatchMail(
          recipient.email,
          `[${workspace.workspaceName}] New comment on "${task.title}"`,
          buildEmailHtml({
            brandName: workspace.workspaceName,
            badgeText: 'New Comment',
            heading: task.title,
            intro: `${author.name} left a new comment on this task:`,
            quote: commentContent,
            details: [
              { label: 'Assigned To', value: task.assignedTo.name },
              { label: 'Project', value: task.project?.name ?? 'Team Board' },
            ],
            ctaLabel: 'Reply on Task',
            ctaUrl: link,
          }),
        );
      }
    });
  },

  /** Fire-and-forget welcome email with login credentials when Admin creates a user. */
  sendWelcomeEmail(user: { name: string; email: string; role: string; department?: string | null; designation?: string | null }, plainPassword: string): void {
    fireAndForget('user.welcome', async () => {
      const workspace = await getWorkspaceSettings();
      await dispatchMail(
        user.email,
        `Welcome to ${workspace.workspaceName}! Your account is ready`,
        buildEmailHtml({
          brandName: workspace.workspaceName,
          badgeText: 'Welcome',
          heading: `Welcome aboard, ${user.name}!`,
          intro: `An administrator has created your ${workspace.workspaceName} account. Sign in with the credentials below and change your password in Settings > Security.`,
          details: [
            { label: 'Login URL', value: `${env.appUrl}/login` },
            { label: 'Email', value: user.email },
            { label: 'Temporary Password', value: plainPassword },
            { label: 'Role', value: user.role },
            ...(user.department ? [{ label: 'Department', value: user.department }] : []),
            ...(user.designation ? [{ label: 'Designation', value: user.designation }] : []),
          ],
          ctaLabel: `Sign in to ${workspace.workspaceName}`,
          ctaUrl: `${env.appUrl}/login`,
        }),
      );
    });
  },
  /** Fire-and-forget reminder email for missing daily work updates. */
  sendDailyReminderEmail(user: { name: string; email: string }, title: string, body: string): void {
    fireAndForget('daily.reminder', async () => {
      const workspace = await getWorkspaceSettings();
      await dispatchMail(
        user.email,
        `[${workspace.workspaceName}] ${title}`,
        buildEmailHtml({
          brandName: workspace.workspaceName,
          badgeText: 'Daily Update',
          heading: title,
          intro: `Hi ${user.name}, ${body}`,
          ctaLabel: 'Submit Today’s Update',
          ctaUrl: `${env.appUrl}/daily-updates`,
        }),
      );
    });
  },
};
