import path from 'path';
import type { OperatorRole } from '../../../domain/authSecurity.ts';
import type { DataClassification } from './DataClassification.ts';

const BLOCKED_NOSQL_OPERATORS = new Set([
  '$where',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$regex',
  '$in',
  '$nin',
  '$or',
  '$and',
  '$expr',
]);

export class DatabaseAccessGuard {
  constructor(
    private readonly classification: DataClassification,
    private readonly allowedBaseDir: string
  ) {}

  public verifyPathConfinement(targetPath: string, customBaseDir?: string): {
    allowed: boolean;
    resolvedPath: string | null;
    reasonCode: string;
  } {
    if (!targetPath || typeof targetPath !== 'string' || targetPath.includes('\u0000')) {
      return { allowed: false, resolvedPath: null, reasonCode: 'INVALID_STORAGE_PATH' };
    }
    const base = path.resolve(customBaseDir ?? this.allowedBaseDir);
    const resolved = path.resolve(base, targetPath);
    if (resolved !== base && !resolved.startsWith(base + path.sep)) {
      return { allowed: false, resolvedPath: null, reasonCode: 'PATH_TRAVERSAL_BLOCKED' };
    }
    return { allowed: true, resolvedPath: resolved, reasonCode: 'PATH_CONFINED' };
  }

  public authorizeStoreOperation(params: {
    actorRole: OperatorRole | string | null | undefined;
    collectionOrTable: string;
    operation: 'READ' | 'WRITE' | 'EXPORT' | 'DELETE';
    queryFilter?: unknown;
  }): { allowed: boolean; reasonCode: string } {
    const level = this.classification.classifyResource(params.collectionOrTable);
    if (!this.classification.isAuthorized(params.actorRole, level)) {
      return {
        allowed: false,
        reasonCode: `DATA_ACCESS_DENIED_CLEARANCE:${level}`,
      };
    }

    if (
      params.actorRole === 'SYSTEM_AGENT' &&
      (params.operation === 'WRITE' || params.operation === 'DELETE' || params.operation === 'EXPORT')
    ) {
      return { allowed: false, reasonCode: 'AGENT_DB_MUTATION_OR_EXPORT_FORBIDDEN' };
    }

    if (
      params.collectionOrTable.toLowerCase().includes('audit') &&
      params.operation === 'DELETE'
    ) {
      return { allowed: false, reasonCode: 'AUDIT_CHAIN_DESTRUCTIVE_DELETE_FORBIDDEN' };
    }

    if (params.queryFilter && typeof params.queryFilter === 'object') {
      const hasUnsafeKey = this.scanUnsafeQueryKeys(params.queryFilter, 0);
      if (hasUnsafeKey) {
        return { allowed: false, reasonCode: 'UNSAFE_NOSQL_OPERATOR_OR_PROTO_IN_QUERY' };
      }
    }

    return { allowed: true, reasonCode: 'DB_ACCESS_ALLOWED' };
  }

  private scanUnsafeQueryKeys(node: unknown, depth: number): boolean {
    if (depth > 8 || !node || typeof node !== 'object') return false;
    if (Array.isArray(node)) {
      return node.some((item) => this.scanUnsafeQueryKeys(item, depth + 1));
    }
    const obj = node as Record<string, unknown>;
    for (const key of Object.getOwnPropertyNames(obj)) {
      if (
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype' ||
        BLOCKED_NOSQL_OPERATORS.has(key)
      ) {
        return true;
      }
      if (this.scanUnsafeQueryKeys(obj[key], depth + 1)) {
        return true;
      }
    }
    return false;
  }
}
