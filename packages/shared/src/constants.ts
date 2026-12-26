export const SUPPORTED_LANGUAGES = ['ta', 'en', 'hi', 'te', 'ml', 'kn'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const UI_LANGUAGES = ['en', 'ta'] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  ta: 'தமிழ் (Tamil)',
  en: 'English',
  hi: 'हिन्दी (Hindi)',
  te: 'తెలుగు (Telugu)',
  ml: 'മലയാളം (Malayalam)',
  kn: 'ಕನ್ನಡ (Kannada)',
};

export const BUSINESS_TYPES = [
  'supermarket',
  'grocery',
  'minimarket',
  'department_store',
  'kirana',
  'other',
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const TENANT_STATUSES = ['onboarding', 'active', 'suspended', 'closed'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const DATA_SCOPES = ['tenant', 'branch', 'own'] as const;
export type DataScope = (typeof DATA_SCOPES)[number];

export const DEVICE_TYPES = ['windows_pos', 'android_mobile', 'web_browser'] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export const SECURITY_LIMITS = {
  MAX_PIN_FAILED_ATTEMPTS: 5,
  PIN_LOCKOUT_MINUTES: 15,
  TEMP_PIN_DEFAULT_HOURS: 24,
  SESSION_TTL_HOURS: 24 * 7,
  DEFAULT_PAGE_SIZE: 25,
  MAX_PAGE_SIZE: 100,
  ZCQL_MAX_ROWS: 300,
  IDEMPOTENCY_TTL_HOURS: 24,
} as const;

export const CATALYST_PROJECT = {
  PROJECT_ID: '81697000000222001',
  ORG_ID: 60091650180,
  APP_ADMIN_ROLE_ID: '81697000000222006',
  APP_USER_ROLE_ID: '81697000000222007',
  DEFAULT_TIMEZONE: 'Asia/Kolkata',
  DEFAULT_CURRENCY: 'INR',
} as const;
