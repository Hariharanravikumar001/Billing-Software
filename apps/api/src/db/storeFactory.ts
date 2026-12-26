import type { Request } from 'express';
import type { DataStoreAdapter } from './types';
import { CatalystDataStoreAdapter } from './catalystStore';
import { MemoryDataStoreAdapter } from './memoryStore';
import type { AppConfig } from '../config/env';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const catalyst = require('zcatalyst-sdk-node');

export interface RequestStoreResolver {
  getStore(req: Request): DataStoreAdapter;
  getCatalystApp(req: Request): unknown | null;
}

export function createStoreResolver(config: AppConfig, injectedStore?: DataStoreAdapter): RequestStoreResolver {
  if (injectedStore) {
    return {
      getStore: () => injectedStore,
      getCatalystApp: () => null,
    };
  }

  if (config.dataStoreMode === 'memory') {
    if (config.nodeEnv === 'production') {
      throw new Error('SECURITY FATAL: memory store is forbidden in production');
    }
    const mem = new MemoryDataStoreAdapter();
    return {
      getStore: () => mem,
      getCatalystApp: () => null,
    };
  }

  return {
    getStore(req: Request): DataStoreAdapter {
      const app = catalyst.initialize(req);
      return new CatalystDataStoreAdapter(app);
    },
    getCatalystApp(req: Request): unknown {
      return catalyst.initialize(req);
    },
  };
}
