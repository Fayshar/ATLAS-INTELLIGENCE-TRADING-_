import { OriginValidator } from './OriginValidator.ts';
import { SchemaValidator } from './SchemaValidator.ts';

export class RequestValidator {
  constructor(
    private readonly originValidator: OriginValidator,
    private readonly schemaValidator: SchemaValidator
  ) {}

  public validateHttpRequest(params: {
    method: string;
    path: string;
    origin?: string;
    host?: string;
    contentType?: string;
    body?: unknown;
  }): { valid: boolean; httpStatus: number; reasonCode: string; details?: string } {
    if (params.path.includes('\u0000') || params.path.length > 1024) {
      return {
        valid: false,
        httpStatus: 400,
        reasonCode: 'INVALID_REQUEST_PATH',
        details: 'Malformed or oversized URL path.',
      };
    }

    const originRes = this.originValidator.isAllowedOrigin(params.origin, params.host);
    if (!originRes.allowed) {
      return {
        valid: false,
        httpStatus: 403,
        reasonCode: originRes.reasonCode,
        details: 'Request origin is outside trusted allowlist.',
      };
    }

    if (params.body !== undefined && params.body !== null) {
      const schemaRes = this.schemaValidator.validateJsonStructure(params.body);
      if (!schemaRes.valid) {
        return {
          valid: false,
          httpStatus: 400,
          reasonCode: schemaRes.reasonCode,
          details: schemaRes.details,
        };
      }
    }

    return {
      valid: true,
      httpStatus: 200,
      reasonCode: 'REQUEST_VALIDATED',
    };
  }
}
