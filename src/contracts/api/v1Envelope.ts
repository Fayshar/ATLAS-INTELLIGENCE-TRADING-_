export interface V1ResponseMeta {
  requestId: string;
  correlationId?: string;
  timestampUtc: string;
  version: 'v1';
}

export interface V1ErrorPayload {
  code: string;
  reason: string;
  details?: unknown;
}

export interface V1Envelope<T = unknown> {
  data: T | null;
  meta: V1ResponseMeta;
  error: V1ErrorPayload | null;
}
