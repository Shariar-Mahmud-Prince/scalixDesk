import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { authenticate } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/error';
import { UPLOADS_ROOT } from './middleware/upload';
import healthRoutes from './routes/health.routes';
import authRoutes from './routes/auth.routes';
import usersRoutes from './routes/users.routes';
import departmentsRoutes from './routes/departments.routes';
import boardsRoutes from './routes/boards.routes';
import projectsRoutes from './routes/projects.routes';
import tasksRoutes from './routes/tasks.routes';
import dashboardRoutes from './routes/dashboard.routes';
import adminRoutes from './routes/admin.routes';
import workspaceRoutes from './routes/workspace.routes';
import notificationsRoutes from './routes/notifications.routes';
import dailyUpdatesRoutes from './routes/daily-updates.routes';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.TRUST_PROXY > 0) {
    app.set('trust proxy', env.TRUST_PROXY);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false,
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} is not allowed by CORS`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.isProduction ? 'combined' : 'dev'));
  }

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
    message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Rate limit exceeded. Slow down and retry.' } },
  });
  app.use('/api', apiLimiter);

  // Static uploaded avatars & workspace logos
  app.use('/uploads', express.static(UPLOADS_ROOT, { maxAge: '7d', etag: true }));

  // Public routes
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);

  // Protected routes
  app.use('/api/users', authenticate, usersRoutes);
  app.use('/api/departments', authenticate, departmentsRoutes);
  app.use('/api/boards', authenticate, boardsRoutes);
  app.use('/api/projects', authenticate, projectsRoutes);
  app.use('/api/tasks', authenticate, tasksRoutes);
  app.use('/api/dashboard', authenticate, dashboardRoutes);
  app.use('/api/workspace', authenticate, workspaceRoutes);
  app.use('/api/notifications', authenticate, notificationsRoutes);
  app.use('/api/daily-updates', authenticate, dailyUpdatesRoutes);
  app.use('/api/admin', authenticate, adminRoutes);

  // Serve built React frontend in single-server deployments (e.g. Hostinger Cloud Hosting)
  const frontendDistCandidates = [
    path.resolve(process.cwd(), 'frontend', 'dist'),
    path.resolve(process.cwd(), '..', 'frontend', 'dist'),
    path.resolve(__dirname, '..', '..', '..', 'frontend', 'dist'),
  ];
  const frontendDist = frontendDistCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

  if (frontendDist && env.NODE_ENV !== 'test') {
    app.use(
      '/assets',
      express.static(path.join(frontendDist, 'assets'), { maxAge: '30d', immutable: true }),
    );
    app.use(express.static(frontendDist, { index: false }));

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
