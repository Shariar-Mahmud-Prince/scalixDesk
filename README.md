# ScalixDesk — Team Project Management System

Production-ready, full-stack internal team Project Management System built with **React + TypeScript + Tailwind CSS**, **Node.js + Express + Prisma + MySQL 8**, and **Redis (`ioredis`)** caching.

---

## Project Structure

```text
ScalixDesk/
├── backend/
│   ├── prisma/
│   │   ├── migrations/
│   │   │   ├── migration_lock.toml
│   │   │   └── 20261206000000_init/migration.sql
│   │   ├── schema.prisma          # MySQL 8 schema with indexes & relations
│   │   └── seed.ts                # Idempotent default Admin + departments + settings
│   ├── src/
│   │   ├── config/env.ts          # Zod-validated runtime configuration
│   │   ├── lib/                   # Prisma, ioredis (fail-fast), logger
│   │   ├── middleware/            # JWT auth, RBAC guards, Zod validator, error handler
│   │   ├── routes/                # auth, users, departments, boards, projects, tasks, dashboard, admin, health
│   │   ├── services/              # CacheService, invalidation, token rotation, task/project/user/settings/activity
│   │   ├── validation/schemas.ts  # Zod request schemas
│   │   ├── app.ts                 # Express application factory
│   │   └── index.ts               # HTTP server + graceful shutdown
│   ├── Dockerfile
│   ├── docker-entrypoint.sh
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── api/client.ts          # Typed REST API client
│   │   ├── components/
│   │   │   ├── auth/              # ChangePasswordModal
│   │   │   ├── layout/            # Responsive AppLayout & Department-grouped Sidebar
│   │   │   ├── projects/          # CreateProjectModal, EditProjectModal, ProjectMembersModal
│   │   │   ├── tasks/             # KanbanBoard (@dnd-kit), TaskTableView, TaskFilterBar, AssignTaskModal, TaskDetailDrawer
│   │   │   └── ui/                # Avatar, Badge, Modal, ToastContainer
│   │   ├── lib/                   # Axios interceptor w/ silent token refresh, formatters
│   │   ├── pages/                 # LoginPage, DashboardPage, UserBoardPage, ProjectSpacePage, AdminPanelPage
│   │   ├── store/                 # Zustand auth & UI/theme stores
│   │   └── types/                 # Shared frontend DTO types
│   ├── Dockerfile
│   ├── nginx.conf
│   └── .env.example
├── nginx/nginx.conf               # Docker reverse proxy (/api -> backend, / -> frontend)
├── deploy/
│   ├── ecosystem.config.cjs       # PM2 cluster config for bare-metal VPS
│   └── nginx-vps.conf             # Bare-metal VPS Nginx config
├── docker-compose.yml             # Full stack: MySQL 8 + Redis 7 + Backend + Frontend + Nginx
├── .env.example
└── DEPLOYMENT.md                  # Ubuntu VPS deployment guide (Docker & PM2+Nginx)
```

---

## Strict RBAC & Visibility Matrix

All rules are enforced on **both** the Express backend (returning `403 Forbidden`) and the React frontend UI:

| Capability | ADMIN | Regular USER |
| --- | --- | --- |
| Add / Edit / Deactivate / Delete Users & Departments | Allowed | `403 Forbidden` |
| View any User Board | Allowed (all tasks unmasked) | Allowed (private project tasks outside their access are masked) |
| Create / Assign a Task to any User Board | Allowed | Allowed |
| Edit Task fields (`title`, `description`, `assignee`, `priority`, `dueDate`, `status`, `project`) | Allowed on any board | `403 Forbidden` (read-only) |
| Move Task status/column (`PATCH /api/tasks/:id/move`) | Allowed on any board | `403 Forbidden` by default; optionally allowed for own assigned tasks if Admin toggles `allowAssigneeStatusUpdate` |
| Delete Task | Allowed on any board | Allowed **only** if `task.createdById === currentUser.id`; otherwise `403 Forbidden` |
| Create Private Project Space | Allowed | Allowed |
| Manage Project Members | Allowed on any project | Allowed for Project Creator / `OWNER` |
| View / Access Private Project Space (`/api/projects/:id`) | Allowed on all projects | Allowed **only** if Creator or explicit `project_members` entry; otherwise `403 Forbidden` |

---

## Redis Caching Architecture

Implemented in `backend/src/services/cache.service.ts` and `backend/src/services/invalidation.ts`:

| Cache Key | TTL | Invalidated When |
| --- | --- | --- |
| `cache:users:all` | 10 min | Any user created, updated, deactivated, or deleted |
| `cache:user:{userId}` | 10 min | That user is updated, deactivated, or deleted |
| `cache:board:user:{userId}` | 5 min | Any task assigned to / moved from / updated / commented / deleted on that board, or user/project metadata changes |
| `cache:projects:user:{userId}` | 5 min | Any project created/updated/deleted, project membership changed, or project task count changed |
| `cache:project:{projectId}:tasks` | 5 min | Any task created/updated/moved/commented/deleted in that project |
| `cache:settings` & `cache:departments` | 10 min | Admin updates settings or department/designation catalog |

**Graceful Fallback:** `ioredis` runs with `enableOfflineQueue: false` and a 2s command timeout. If Redis goes offline, all reads fall through cleanly to MySQL without blocking requests. When Redis reconnects, the `cache:*` namespace is flushed automatically so stale data never survives an outage.

---

## Local Development Quickstart (pnpm)

1. Install dependencies for all workspaces:
   ```bash
   pnpm install
   ```
2. Start MySQL 8 and Redis 7 (e.g. via Docker):
   ```bash
   docker compose up -d mysql redis
   ```
3. Configure `backend/.env` (`cp backend/.env.example backend/.env`), apply migrations, and seed the default Admin account:
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```
4. Run unit tests across backend & frontend:
   ```bash
   pnpm test
   ```
5. Start backend and frontend dev servers (in two terminals):
   ```bash
   pnpm dev:backend   # http://localhost:4000
   pnpm dev:frontend  # http://localhost:5173
   ```
6. Open `http://localhost:5173` and sign in with the seeded Admin account from `backend/.env` (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`).

For production deployment on an Ubuntu VPS (Docker Compose or PM2 + Nginx), see [DEPLOYMENT.md](./DEPLOYMENT.md).

### Fast checks and local port overrides

`pnpm test:unit` runs backend unit tests and frontend tests without MySQL or Redis.
`pnpm test:integration` runs the database-backed API and security checks. `pnpm test`
continues to run both categories.

Integration tests always use the isolated `scalixdesk_test` database. Set
`TEST_DATABASE_URL` to override local test connection credentials without changing
`.env` or `.env.test`. If MySQL requires a pinned server public key, set
`TEST_MYSQL_SERVER_PUBLIC_KEY_FILE` to a trusted PEM public-key file; the runner
does not enable unauthenticated network key retrieval.

If the default API port is unavailable, use matching backend and frontend settings
in two PowerShell terminals:

```powershell
$env:PORT = '5400'
pnpm dev:backend
```

```powershell
$env:API_PROXY_TARGET = 'http://127.0.0.1:5400'
pnpm dev:frontend
```

The default proxy target remains `http://127.0.0.1:4000`.
