# ScalixDesk — Ubuntu VPS Deployment Guide

This guide covers two production deployment options on Ubuntu 22.04 / 24.04 LTS:

- **Option A (Recommended):** Docker Compose (`App + MySQL 8 + Redis 7 + Nginx`) behind host HTTPS (Certbot or Caddy/Nginx).
- **Option B:** Bare-metal VPS with `Nginx + PM2 + MySQL 8 + Redis 7`.

---

## Prerequisites (Both Options)

1. Point your domain's `A` record (e.g., `pm.example.com`) to your VPS IPv4 address.
2. Harden firewall (UFW):
   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw --force enable
   ```
3. Clone or upload the repository to `/var/www/scalixdesk`:
   ```bash
   sudo mkdir -p /var/www/scalixdesk
   sudo chown -R $USER:$USER /var/www/scalixdesk
   git clone <your-repo-url> /var/www/scalixdesk
   cd /var/www/scalixdesk
   ```

---

## Option A — Docker Compose Deployment (Fastest & Isolated)

### 1. Install Docker Engine & Compose Plugin
```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker
docker --version && docker compose version
```

### 2. Configure Production Environment
```bash
cp .env.example .env
```

Generate cryptographically strong secrets:
```bash
openssl rand -hex 24   # use for MYSQL_PASSWORD (URL-safe hex)
openssl rand -hex 24   # use for MYSQL_ROOT_PASSWORD
openssl rand -hex 24   # use for REDIS_PASSWORD
openssl rand -hex 48   # use for JWT_ACCESS_SECRET
openssl rand -hex 48   # use for JWT_REFRESH_SECRET
```

Edit `.env` and set:
- `HTTP_PORT=8080` (if terminating SSL with host Nginx/Certbot on 80/443) OR `HTTP_PORT=80` (if behind Cloudflare/load balancer).
- `CORS_ORIGIN=https://pm.example.com`
- `COOKIE_SECURE=true` (required when served over HTTPS)
- `TRUST_PROXY=2` (if host Nginx forwards to container Nginx -> API; use `1` if container Nginx is directly internet-facing)
- `SEED_ADMIN_EMAIL` and a strong `SEED_ADMIN_PASSWORD`.

### 3. Build & Launch Stack
```bash
docker compose up -d --build
```
The backend container entrypoint automatically applies Prisma MySQL migrations (`prisma migrate deploy`) and runs the idempotent seed script (`node dist/prisma/seed.js`) to create the initial Admin user.

### 4. Verify Health
```bash
docker compose ps
curl -s http://127.0.0.1:8080/api/health | jq .
```
Expected response:
```json
{
  "status": "healthy",
  "services": {
    "mysql": { "status": "up", "latencyMs": 1.2 },
    "redis": { "status": "up", "state": "ready", "latencyMs": 0.4 }
  }
}
```

### 5. Host HTTPS Reverse Proxy (Certbot)
If `HTTP_PORT=8080` in `.env`, install Nginx + Certbot on the host:
```bash
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx
sudo tee /etc/nginx/sites-available/scalixdesk >/dev/null <<'EOF'
server {
    listen 80;
    server_name pm.example.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF
sudo ln -sf /etc/nginx/sites-available/scalixdesk /etc/nginx/sites-enabled/scalixdesk
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d pm.example.com
```

### Updating Docker Deployment
```bash
cd /var/www/scalixdesk
git pull
docker compose up -d --build
```

---

## Option B — Bare-Metal VPS (Nginx + PM2 + MySQL 8 + Redis 7)

### 1. Install System Dependencies
```bash
sudo apt update && sudo apt upgrade -y
# Node.js 22 LTS + pnpm (via corepack) + PM2
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs mysql-server redis-server nginx certbot python3-certbot-nginx
sudo corepack enable && sudo corepack prepare pnpm@10.6.5 --activate
sudo pnpm add -g pm2
```

### 2. Provision MySQL 8 Database
```bash
sudo mysql <<'SQL'
CREATE DATABASE IF NOT EXISTS scalixdesk CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'scalixdesk'@'127.0.0.1' IDENTIFIED BY 'REPLACE_WITH_STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON scalixdesk.* TO 'scalixdesk'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
```

### 3. Secure & Optimize Redis
Edit `/etc/redis/redis.conf`:
```conf
bind 127.0.0.1 ::1
requirepass REPLACE_WITH_STRONG_REDIS_PASSWORD
maxmemory 256mb
maxmemory-policy allkeys-lru
appendonly yes
```
Restart Redis:
```bash
sudo systemctl enable --now redis-server
sudo systemctl restart redis-server
```

### 4. Configure Backend Environment & Build
```bash
cd /var/www/scalixdesk/backend
cp .env.example .env
```
Edit `backend/.env`:
```env
NODE_ENV=production
PORT=4000
DATABASE_URL=mysql://scalixdesk:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:3306/scalixdesk
REDIS_URL=redis://:REPLACE_WITH_STRONG_REDIS_PASSWORD@127.0.0.1:6379/0
JWT_ACCESS_SECRET=<openssl rand -hex 48>
JWT_REFRESH_SECRET=<openssl rand -hex 48>
JWT_ACCESS_EXPIRES_IN=15m
REFRESH_TOKEN_TTL_DAYS=7
CORS_ORIGIN=https://pm.example.com
COOKIE_SECURE=true
TRUST_PROXY=1
SEED_ADMIN_NAME=System Admin
SEED_ADMIN_EMAIL=admin@pm.example.com
SEED_ADMIN_PASSWORD=<strong-initial-password>
```

Install workspace dependencies, migrate, seed, and build:
```bash
cd /var/www/scalixdesk
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
pnpm --filter scalixdesk-backend seed:prod
```

### 5. Build Frontend Bundle
*(Already built by `pnpm build` above; to rebuild with a custom API URL:)*
```bash
cd /var/www/scalixdesk/frontend
VITE_API_URL=/api pnpm build
```

### 6. Start Backend with PM2
```bash
sudo mkdir -p /var/log/scalixdesk
sudo chown -R $USER:$USER /var/log/scalixdesk
cd /var/www/scalixdesk
pm2 start deploy/ecosystem.config.cjs --env production
pm2 save
pm2 startup   # run the printed sudo command to survive reboots
```

### 7. Configure Nginx & Issue TLS Certificate
```bash
sudo cp /var/www/scalixdesk/deploy/nginx-vps.conf /etc/nginx/sites-available/scalixdesk
sudo sed -i 's/pm.example.com/YOUR_REAL_DOMAIN/g' /etc/nginx/sites-available/scalixdesk
sudo ln -sf /etc/nginx/sites-available/scalixdesk /etc/nginx/sites-enabled/scalixdesk
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d YOUR_REAL_DOMAIN
```

---

## Daily Automated MySQL Backups (Recommended)

Add a cron job (`crontab -e`) to back up MySQL every night at 03:00 UTC and retain 14 days:

**Docker:**
```cron
0 3 * * * mkdir -p /var/backups/scalixdesk && docker compose -f /var/www/scalixdesk/docker-compose.yml exec -T mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" scalixdesk | gzip > /var/backups/scalixdesk/db-$(date +\%F).sql.gz && find /var/backups/scalixdesk -name "*.sql.gz" -mtime +14 -delete
```

**Bare-metal:**
```cron
0 3 * * * mkdir -p /var/backups/scalixdesk && mysqldump --single-transaction scalixdesk | gzip > /var/backups/scalixdesk/db-$(date +\%F).sql.gz && find /var/backups/scalixdesk -name "*.sql.gz" -mtime +14 -delete
```
