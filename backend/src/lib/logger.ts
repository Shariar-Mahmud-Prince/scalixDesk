/* eslint-disable no-console */
type Level = 'debug' | 'info' | 'warn' | 'error';

const isProduction = process.env.NODE_ENV === 'production';

const SENSITIVE_KEY = /password|secret|token|private[_-]?key|firebase|authorization|cookie/i;

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redact(nested);
    }
    return out;
  }
  if (typeof value === 'string' && /password_hash|secret_encrypted|password_encrypted|BEGIN [A-Z ]*PRIVATE KEY/i.test(value)) {
    return '[redacted]';
  }
  return value;
}

function write(level: Level, message: string, meta?: unknown): void {
  if (level === 'debug' && isProduction) return;
  const timestamp = new Date().toISOString();
  let metaText = '';
  if (meta instanceof Error) {
    const safeMessage = SENSITIVE_KEY.test(meta.message) ? 'sensitive error redacted' : meta.message;
    metaText = ` ${meta.name}: ${safeMessage}${isProduction ? '' : `\n${meta.stack ?? ''}`}`;
  } else if (meta !== undefined) {
    try {
      metaText = ` ${JSON.stringify(redact(meta))}`;
    } catch {
      metaText = ' [unserializable meta]';
    }
  }
  const line = `${timestamp} [${level.toUpperCase()}] ${message}${metaText}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (message: string, meta?: unknown) => write('debug', message, meta),
  info: (message: string, meta?: unknown) => write('info', message, meta),
  warn: (message: string, meta?: unknown) => write('warn', message, meta),
  error: (message: string, meta?: unknown) => write('error', message, meta),
};
