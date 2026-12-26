const REDACT_KEYS = new Set([
  'password',
  'password_hash',
  'passwordHash',
  'pin',
  'pin_hash',
  'pinHash',
  'token',
  'sessionToken',
  'token_hash',
  'deviceToken',
  'device_secret_hash',
  'authorization',
  'secret',
  'otp',
  'cardNumber',
  'cvv',
]);

export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = REDACT_KEYS.has(k) ? '[REDACTED]' : redactSensitive(v, depth + 1);
  }
  return out;
}

export function log(level: 'info' | 'warn' | 'error', message: string, meta?: Record<string, unknown>): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta: redactSensitive(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}
