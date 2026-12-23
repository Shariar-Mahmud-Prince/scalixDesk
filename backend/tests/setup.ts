import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const TEST_DATABASE = 'scalixdesk_test';
const backendRoot = path.resolve(__dirname, '..');

interface MysqlParts {
  host: string;
  port: number;
  user: string;
  password: string;
}

function parseMysqlUrl(raw: string): MysqlParts {
  const withoutScheme = raw.replace(/^mysql:\/\//, '');
  const at = withoutScheme.lastIndexOf('@');
  if (at <= 0) throw new Error('DATABASE_URL is not a MySQL URL');
  const auth = withoutScheme.slice(0, at);
  const rest = withoutScheme.slice(at + 1);
  const colon = auth.indexOf(':');
  const user = decodeURIComponent(colon === -1 ? auth : auth.slice(0, colon));
  const password = decodeURIComponent(colon === -1 ? '' : auth.slice(colon + 1));
  const slash = rest.indexOf('/');
  const hostport = (slash === -1 ? rest : rest.slice(0, slash)).split('?')[0];
  const [host, portRaw] = hostport.split(':');
  return { host, port: Number(portRaw || 3306), user, password };
}

function mysqlUrl(parts: MysqlParts, database: string): string {
  if (database !== TEST_DATABASE) {
    throw new Error(`Refusing to point tests at database "${database}"`);
  }
  return `mysql://${encodeURIComponent(parts.user)}:${encodeURIComponent(parts.password)}@${parts.host}:${parts.port}/${database}`;
}

const envFile = path.join(backendRoot, '.env');
const testEnvFile = path.join(backendRoot, '.env.test');
const fileEnv = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const testEnv = fs.existsSync(testEnvFile) ? dotenv.parse(fs.readFileSync(testEnvFile)) : {};
const sourceUrl = process.env.TEST_DATABASE_URL || testEnv.DATABASE_URL || fileEnv.DATABASE_URL || process.env.DATABASE_URL;
if (!sourceUrl) {
  throw new Error('DATABASE_URL is required to provision the isolated scalixdesk_test database');
}

const parts = parseMysqlUrl(sourceUrl);
const testUrl = mysqlUrl(parts, TEST_DATABASE);
// Optionally pin a trusted server public key for MySQL 8 authentication without
// enabling unauthenticated public-key retrieval on the network.
const serverPublicKeyFile = process.env.TEST_MYSQL_SERVER_PUBLIC_KEY_FILE;
const mysqlOptions = serverPublicKeyFile ? { serverPublicKey: fs.readFileSync(serverPublicKeyFile) } : {};

if (process.env.TEST_DATABASE_URL || !testEnv.DATABASE_URL) {
  const admin = await mysql.createConnection({
    ...mysqlOptions,
    host: parts.host,
    port: parts.port,
    user: parts.user,
    password: parts.password,
    multipleStatements: false,
  });
  await admin.query(
    `CREATE DATABASE IF NOT EXISTS \`${TEST_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  await admin.end();
}

const probe = await mysql.createConnection({ uri: testUrl, ...mysqlOptions });
const [rows] = await probe.query('SELECT DATABASE() AS db');
await probe.end();
const activeDatabase = (rows as Array<{ db: string }>)[0]?.db;
if (activeDatabase !== TEST_DATABASE) {
  throw new Error(`Refusing to run tests against database "${activeDatabase ?? 'unknown'}"`);
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testUrl;
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'unit_test_jwt_access_secret_key_0123456789';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'unit_test_jwt_refresh_secret_key_0123456789';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || process.env.JWT_REFRESH_SECRET;

const redisSource = testEnv.REDIS_URL || fileEnv.REDIS_URL;
if (redisSource) {
  const redis = new URL(redisSource);
  redis.pathname = '/15';
  process.env.REDIS_URL = redis.toString();
}

execSync('npx prisma migrate deploy', {
  cwd: backendRoot,
  env: { ...process.env, DATABASE_URL: testUrl },
  stdio: 'pipe',
});
