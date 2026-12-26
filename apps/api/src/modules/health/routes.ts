import { Router } from 'express';
import type { AppConfig } from '../../config/env';

export function createHealthRouter(config: AppConfig): Router {
  const router = Router();
  router.get('/', (req, res) => {
    res.status(200).json({
      success: true,
      data: {
        service: 'smart-retail-os-api',
        version: '0.1.0',
        phase: 1,
        environment: config.nodeEnv,
        dataStoreMode: req.store.mode,
        timestamp: new Date().toISOString(),
      },
      meta: { requestId: req.requestId },
    });
  });
  return router;
}
