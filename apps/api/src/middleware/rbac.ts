import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors';

export function requirePermission(permissionKey: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError('UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!req.auth.permissions.has(permissionKey)) {
      next(new AppError('FORBIDDEN', `Missing required permission: ${permissionKey}`));
      return;
    }
    next();
  };
}

export function requireSuperAdmin() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError('UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!req.auth.isSuperAdmin) {
      next(new AppError('SUPER_ADMIN_REQUIRED', 'SaaS Super-Admin privileges are required for this resource'));
      return;
    }
    next();
  };
}

export function assertBranchScope(req: Request, targetBranchId: string): void {
  if (!req.auth) {
    throw new AppError('UNAUTHORIZED', 'Authentication required');
  }
  if (req.auth.dataScope === 'branch' && req.auth.branchId && req.auth.branchId !== targetBranchId) {
    throw new AppError('FORBIDDEN', 'Cross-branch access is not permitted for your role');
  }
}
