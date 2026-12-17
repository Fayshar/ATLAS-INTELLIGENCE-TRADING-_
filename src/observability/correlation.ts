import type express from 'express';
import { generateCorrelationId } from '../shared/identifiers/correlation.ts';

export type CorrelationRequest = express.Request & { correlationId?: string };

export function correlationIdMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const incoming = req.header('x-correlation-id');
  const correlationId =
    typeof incoming === 'string' && incoming.trim().length > 0
      ? incoming.trim().slice(0, 96)
      : generateCorrelationId('REQ');
  (req as CorrelationRequest).correlationId = correlationId;
  res.setHeader('X-Correlation-ID', correlationId);
  next();
}
