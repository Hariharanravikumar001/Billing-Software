import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { AppConfig } from './config/env';
import type { DataStoreAdapter } from './db/types';
import { createStoreResolver } from './db/storeFactory';
import { attachRequestContext } from './middleware/requestContext';
import { createRateLimiter } from './middleware/rateLimit';
import { createAuthMiddleware } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createHealthRouter } from './modules/health/routes';
import { createAuthRouter } from './modules/auth/routes';
import { createTenantsRouter } from './modules/tenants/routes';
import { createBranchesRouter } from './modules/branches/routes';
import { createRolesRouter } from './modules/roles/routes';
import { createEmployeesRouter } from './modules/employees/routes';
import { createAuditRouter } from './modules/audit/routes';
import { createSuperAdminRouter } from './modules/super-admin/routes';
import { createProductsRouter } from './modules/products/routes';
import { createInventoryRouter } from './modules/inventory/routes';
import { createPosRouter } from './modules/pos/routes';
import { createPurchasesRouter } from './modules/purchases/routes';
import { createCustomersRouter } from './modules/customers/routes';
import { createFinanceRouter } from './modules/finance/routes';
import { createSyncRouter } from './modules/sync/routes';
import { createAiRouter } from './modules/ai/routes';
import { createSaaSAndCommerceRouters } from './modules/saas/routes';

export function createApp(config: AppConfig, injectedStore?: DataStoreAdapter) {
  const app = express();
  const resolver = createStoreResolver(config, injectedStore);
  const authMiddleware = createAuthMiddleware(config);
  const authRateLimiter = createRateLimiter(30, 15 * 60 * 1000);

  app.set('trust proxy', 1);
  app.use(helmet());
  // Catalyst AppSail edge (ZGS) manages CORS headers in cloud deployments;
  // applying Express cors() alongside it causes duplicate Access-Control-Allow-Origin headers.
  if (!process.env.X_ZOHO_CATALYST_LISTEN_PORT) {
    app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin || config.allowedOrigins.includes('*') || config.allowedOrigins.includes(origin)) {
            callback(null, true);
            return;
          }
          callback(null, false);
        },
        credentials: true,
      }),
    );
  }
  app.use(express.json({ limit: '1mb' }));
  app.use(attachRequestContext(resolver));

  const api = express.Router();
  const { subscriptions, integrations, storefront } = createSaaSAndCommerceRouters(authMiddleware);

  api.use('/health', createHealthRouter(config));
  api.use('/auth', createAuthRouter(authMiddleware, authRateLimiter));
  api.use('/storefront', storefront);
  api.use('/subscriptions', subscriptions);
  api.use('/tenants', authMiddleware, createTenantsRouter());
  api.use('/branches', authMiddleware, createBranchesRouter());
  api.use('/roles', authMiddleware, createRolesRouter());
  api.use('/employees', authMiddleware, createEmployeesRouter());
  api.use('/audit-logs', authMiddleware, createAuditRouter());
  api.use('/products', authMiddleware, createProductsRouter());
  api.use('/inventory', authMiddleware, createInventoryRouter());
  api.use('/pos', authMiddleware, createPosRouter());
  api.use('/purchases', authMiddleware, createPurchasesRouter());
  api.use('/customers', authMiddleware, createCustomersRouter());
  api.use('/finance', authMiddleware, createFinanceRouter());
  api.use('/sync', authMiddleware, createSyncRouter());
  api.use('/ai', authMiddleware, createAiRouter());
  api.use('/integrations', integrations);
  api.use('/super-admin', authMiddleware, createSuperAdminRouter());

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
