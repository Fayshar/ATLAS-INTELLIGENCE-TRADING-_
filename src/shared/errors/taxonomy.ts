import type { AtlasErrorCode } from './codes.ts';
import { HTTP_STATUS, type HttpStatusCode } from '../constants/httpCodes.ts';

export type AtlasErrorCategory =
  | 'RISK'
  | 'BROKER'
  | 'DATA'
  | 'AUTONOMY'
  | 'GOVERNANCE'
  | 'TREASURY'
  | 'VALIDATION'
  | 'AUTH'
  | 'SYSTEM';

export class AtlasError extends Error {
  readonly code: AtlasErrorCode;
  readonly category: AtlasErrorCategory;
  readonly statusCode: HttpStatusCode;
  readonly details?: Record<string, unknown>;
  readonly timestampUtc: string;

  constructor(params: {
    code: AtlasErrorCode;
    category: AtlasErrorCategory;
    message: string;
    statusCode?: HttpStatusCode;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = new.target.name;
    this.code = params.code;
    this.category = params.category;
    this.statusCode = params.statusCode ?? HTTP_STATUS.UNPROCESSABLE_ENTITY;
    this.details = params.details;
    this.timestampUtc = new Date().toISOString();
  }
}

export class RiskError extends AtlasError {
  constructor(code: AtlasErrorCode, message: string, details?: Record<string, unknown>) {
    super({ code, category: 'RISK', message, statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, details });
  }
}

export class BrokerError extends AtlasError {
  constructor(code: AtlasErrorCode, message: string, details?: Record<string, unknown>) {
    super({ code, category: 'BROKER', message, statusCode: HTTP_STATUS.BAD_GATEWAY, details });
  }
}

export class DataError extends AtlasError {
  constructor(code: AtlasErrorCode, message: string, details?: Record<string, unknown>) {
    super({ code, category: 'DATA', message, statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, details });
  }
}

export class AutonomyError extends AtlasError {
  constructor(code: AtlasErrorCode, message: string, details?: Record<string, unknown>) {
    super({ code, category: 'AUTONOMY', message, statusCode: HTTP_STATUS.FORBIDDEN, details });
  }
}

export class GovernanceError extends AtlasError {
  constructor(code: AtlasErrorCode, message: string, details?: Record<string, unknown>) {
    super({ code, category: 'GOVERNANCE', message, statusCode: HTTP_STATUS.FORBIDDEN, details });
  }
}

export class TreasuryError extends AtlasError {
  constructor(code: AtlasErrorCode, message: string, details?: Record<string, unknown>) {
    super({ code, category: 'TREASURY', message, statusCode: HTTP_STATUS.FORBIDDEN, details });
  }
}
