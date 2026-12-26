import type { DataStoreAdapter } from '../db/types';
import type { DataScope } from '@retail/shared';

export interface AuthContext {
  userId: string;
  tenantId: string;
  membershipId: string;
  employeeId?: string;
  roleId: string;
  roleCode: string;
  dataScope: DataScope;
  branchId?: string;
  permissions: Set<string>;
  sessionId?: string;
  email?: string;
  isSuperAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      store: DataStoreAdapter;
      catalystApp: unknown | null;
      auth?: AuthContext;
    }
  }
}

export {};
