export interface SchemaValidationResult {
  valid: boolean;
  reasonCode: string;
  details?: string;
}

export class SchemaValidator {
  private readonly maxDepth: number;
  private readonly maxKeys: number;
  private readonly maxStringLen: number;

  constructor(opts?: { maxDepth?: number; maxKeys?: number; maxStringLen?: number }) {
    this.maxDepth = opts?.maxDepth ?? 14;
    this.maxKeys = opts?.maxKeys ?? 400;
    this.maxStringLen = opts?.maxStringLen ?? 16_384;
  }

  public validateJsonStructure(payload: unknown): SchemaValidationResult {
    if (payload === undefined || payload === null) {
      return { valid: true, reasonCode: 'EMPTY_BODY_OK' };
    }

    let totalKeys = 0;
    const walk = (node: unknown, depth: number): SchemaValidationResult | null => {
      if (depth > this.maxDepth) {
        return {
          valid: false,
          reasonCode: 'SCHEMA_MAX_DEPTH_EXCEEDED',
          details: `Depth exceeded ${this.maxDepth}`,
        };
      }
      if (typeof node === 'string') {
        if (node.length > this.maxStringLen) {
          return {
            valid: false,
            reasonCode: 'SCHEMA_STRING_TOO_LONG',
            details: `String length ${node.length} > ${this.maxStringLen}`,
          };
        }
        return null;
      }
      if (typeof node === 'number' && !Number.isFinite(node)) {
        return {
          valid: false,
          reasonCode: 'SCHEMA_NON_FINITE_NUMBER',
          details: 'NaN or Infinity numeric values are rejected.',
        };
      }
      if (Array.isArray(node)) {
        if (node.length > 1000) {
          return {
            valid: false,
            reasonCode: 'SCHEMA_ARRAY_TOO_LARGE',
            details: `Array length ${node.length} > 1000`,
          };
        }
        for (const item of node) {
          const err = walk(item, depth + 1);
          if (err) return err;
        }
        return null;
      }
      if (node !== null && typeof node === 'object') {
        const obj = node as Record<string, unknown>;
        const keys = Object.getOwnPropertyNames(obj);
        totalKeys += keys.length;
        if (totalKeys > this.maxKeys) {
          return {
            valid: false,
            reasonCode: 'SCHEMA_KEY_BUDGET_EXCEEDED',
            details: `Total JSON keys exceeded ${this.maxKeys}`,
          };
        }
        for (const k of keys) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
            return {
              valid: false,
              reasonCode: 'SCHEMA_FORBIDDEN_PROTOTYPE_KEY',
              details: `Key '${k}' is prohibited.`,
            };
          }
          const err = walk(obj[k], depth + 1);
          if (err) return err;
        }
      }
      return null;
    };

    const failure = walk(payload, 0);
    return failure ?? { valid: true, reasonCode: 'SCHEMA_VALID' };
  }
}
