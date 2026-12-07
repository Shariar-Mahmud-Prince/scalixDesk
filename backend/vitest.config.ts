import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'mysql://test:test@127.0.0.1:3306/scalixdesk_test',
      REDIS_URL: 'redis://127.0.0.1:6379/15',
      JWT_ACCESS_SECRET: 'unit_test_jwt_access_secret_key_0123456789',
      JWT_REFRESH_SECRET: 'unit_test_jwt_refresh_secret_key_0123456789',
    },
  },
});
