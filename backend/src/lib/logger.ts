/* eslint-disable no-console */
type Level = 'debug' | 'info' | 'warn' | 'error';

const isProduction = process.env.NODE_ENV === 'production';

function write(level: Level, message: string, meta?: unknown): void {
  if (level === 'debug' && isProduction) return;
  const timestamp = new Date().toISOString();
  let metaText = '';
  if (meta instanceof Error) {
    metaText = ` ${meta.name}: ${meta.message}${isProduction ? '' : `\n${meta.stack ?? ''}`}`;
  } else if (meta !== undefined) {
    try {
      metaText = ` ${JSON.stringify(meta)}`;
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
