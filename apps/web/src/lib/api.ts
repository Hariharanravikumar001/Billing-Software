export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly payload: ApiErrorPayload,
  ) {
    super(payload.message);
  }
}

const SESSION_KEY = 'sros_session_token';
const SAVED_ACCOUNT_KEY = 'sros_saved_device_account';

export interface SavedDeviceAccount {
  email: string;
  shopName: string;
  employeeCode: string;
  employeeName: string;
  roleCode: string;
  deviceId: string;
  deviceToken: string;
  hasPinSet: boolean;
}

export function getStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) window.sessionStorage.setItem(SESSION_KEY, token);
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getSavedAccount(): SavedDeviceAccount | null {
  try {
    const raw = window.localStorage.getItem(SAVED_ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDeviceAccount>;
    if (!parsed.email || !parsed.deviceToken || !parsed.employeeCode) return null;
    return parsed as SavedDeviceAccount;
  } catch {
    return null;
  }
}

export function setSavedAccount(account: SavedDeviceAccount | null): void {
  try {
    if (account) window.localStorage.setItem(SAVED_ACCOUNT_KEY, JSON.stringify(account));
    else window.localStorage.removeItem(SAVED_ACCOUNT_KEY);
  } catch {
    // ignore storage errors
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api/v1';

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    idempotencyKey?: string;
    deviceToken?: string;
  } = {},
): Promise<{ data: T; meta?: { page?: number; limit?: number; total?: number; requestId?: string } }> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.idempotencyKey) headers['X-Idempotency-Key'] = options.idempotencyKey;
  if (options.deviceToken) headers['X-Device-Token'] = options.deviceToken;

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const json = await response.json();
  if (!response.ok || json.success === false) {
    throw new ApiClientError(response.status, json.error ?? { code: 'INTERNAL_ERROR', message: 'Request failed' });
  }
  return { data: json.data as T, meta: json.meta };
}

export async function apiDownloadFile(path: string, filename: string): Promise<void> {
  const token = getStoredToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE}${path}`, { headers });
  if (!response.ok) {
    throw new ApiClientError(response.status, { code: 'DOWNLOAD_ERROR', message: `Export failed (HTTP ${response.status})` });
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
