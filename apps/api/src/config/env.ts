export type DataStoreMode = 'catalyst' | 'memory';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  dataStoreMode: DataStoreMode;
  allowedOrigins: string[];
  platformAdminEmails: Set<string>;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const port = Number(process.env.X_ZOHO_CATALYST_LISTEN_PORT ?? process.env.PORT ?? 9000);
  const dataStoreMode = (process.env.DATA_STORE_MODE ?? 'catalyst') as DataStoreMode;

  if (nodeEnv === 'production' && dataStoreMode === 'memory') {
    throw new Error('SECURITY FATAL: DATA_STORE_MODE=memory is strictly forbidden in production.');
  }

  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const platformAdminEmails = new Set(
    (process.env.PLATFORM_ADMIN_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );

  return { nodeEnv, port, dataStoreMode, allowedOrigins, platformAdminEmails };
}
