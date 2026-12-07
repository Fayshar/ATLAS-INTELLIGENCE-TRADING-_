// Spec Sec 07: Uniform /api/v1 Response Envelope Middleware { data, meta: { requestId, asof, schemaVersion }, error }
import crypto from 'crypto';
import type express from 'express';

export interface V1ResponseMeta {
  requestId: string;
  asof: string;
  schemaVersion: '1.0';
}

export interface V1ErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface V1Envelope<T = unknown> {
  data: T | null;
  meta: V1ResponseMeta;
  error: V1ErrorPayload | null;
}

export function buildV1Envelope<T>(params: {
  data: T | null;
  error: V1ErrorPayload | null;
  requestId?: string;
  asof?: string;
}): V1Envelope<T> {
  return {
    data: params.data,
    meta: {
      requestId: params.requestId ?? `req_${crypto.randomBytes(8).toString('hex')}`,
      asof: params.asof ?? new Date().toISOString(),
      schemaVersion: '1.0',
    },
    error: params.error,
  };
}

export function sendV1Success<T>(
  res: express.Response,
  data: T,
  statusCode: number = 200,
  requestId?: string
) {
  return res.status(statusCode).json(
    buildV1Envelope({
      data,
      error: null,
      requestId,
    })
  );
}

export function sendV1Error(
  res: express.Response,
  statusCode: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
  requestId?: string
) {
  return res.status(statusCode).json(
    buildV1Envelope({
      data: null,
      error: { code, message, ...(details ? { details } : {}) },
      requestId,
    })
  );
}

/**
 * Middleware mounted on /api/v1/* that assigns X-Request-Id and wraps res.json() payloads
 * cleanly into { data, meta, error } unless already wrapped as a V1Envelope.
 */
export function applyV1EnvelopeMiddleware(
  req: express.Request & { v1RequestId?: string },
  res: express.Response,
  next: express.NextFunction
) {
  const existingReqId = req.header('x-request-id')?.trim();
  const requestId =
    existingReqId && /^[a-zA-Z0-9_-]{4,64}$/.test(existingReqId)
      ? existingReqId
      : `req_${crypto.randomBytes(8).toString('hex')}`;
  req.v1RequestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (
      body &&
      typeof body === 'object' &&
      'meta' in body &&
      'data' in body &&
      'error' in body
    ) {
      return originalJson(body);
    }

    const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const status = res.statusCode || 200;
    const isError = status >= 400 || obj.success === false;

    if (isError) {
      const code =
        typeof obj.code === 'string'
          ? obj.code
          : typeof obj.error === 'string'
          ? obj.error
          : `HTTP_${status}`;
      const message =
        typeof obj.reason === 'string'
          ? obj.reason
          : typeof obj.message === 'string'
          ? obj.message
          : typeof obj.error === 'string'
          ? obj.error
          : 'Request failed';
      return originalJson(
        buildV1Envelope({
          data: null,
          error: { code, message, details: obj },
          requestId,
        })
      );
    }

    return originalJson(
      buildV1Envelope({
        data: body,
        error: null,
        requestId,
      })
    );
  }) as express.Response['json'];

  next();
}
