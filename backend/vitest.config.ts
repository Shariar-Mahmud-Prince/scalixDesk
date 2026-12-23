import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'mysql://placeholder:placeholder@127.0.0.1:3306/scalixdesk_test',
      REDIS_URL: 'redis://127.0.0.1:6379/15',
      JWT_ACCESS_SECRET: 'unit_test_jwt_access_secret_key_0123456789',
      JWT_REFRESH_SECRET: 'unit_test_jwt_refresh_secret_key_0123456789',
      ENCRYPTION_KEY: 'unit_test_encryption_key_0123456789abcd',
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts', 'tests/security/**/*.test.ts'],
          setupFiles: ['./tests/setup.ts'],
        },
      },
    ],
  },
});
