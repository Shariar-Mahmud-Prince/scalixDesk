/**
 * PM2 production process configuration for bare-metal VPS deployments.
 * Usage:
 *   cd /var/www/scalixdesk
 *   pm2 start deploy/ecosystem.config.cjs --env production
 *   pm2 save
 */
module.exports = {
  apps: [
    {
      name: 'scalixdesk-api',
      cwd: './backend',
      script: 'dist/src/index.js',
      instances: 'max',
      exec_mode: 'cluster',
      max_memory_restart: '512M',
      min_uptime: '10s',
      max_restarts: 10,
      kill_timeout: 10000,
      listen_timeout: 10000,
      env_production: {
        NODE_ENV: 'production',
        PORT: 4000,
      },
      error_file: '/var/log/scalixdesk/api-error.log',
      out_file: '/var/log/scalixdesk/api-out.log',
      merge_logs: true,
      time: true,
    },
  ],
};
