import type { NextFunction, Request, Response } from 'express';
import { makeId } from '../lib/id';
import type { RequestStoreResolver } from '../db/storeFactory';

export function attachRequestContext(resolver: RequestStoreResolver) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.header('x-request-id');
    req.requestId = incoming && /^[a-zA-Z0-9_-]{6,64}$/.test(incoming) ? incoming : makeId('req');
    res.setHeader('X-Request-Id', req.requestId);
    try {
      req.catalystApp = resolver.getCatalystApp(req);
      req.store = resolver.getStore(req);
      next();
    } catch (err) {
      next(err);
    }
  };
}
