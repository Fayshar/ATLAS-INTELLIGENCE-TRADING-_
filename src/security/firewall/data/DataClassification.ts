import type { OperatorRole } from '../../../domain/authSecurity.ts';
import type { DataClassificationLevel } from '../core/types.ts';

const CLASSIFICATION_RANK: Record<DataClassificationLevel, number> = {
  PUBLIC: 0,
  INTERNAL: 1,
  CONFIDENTIAL: 2,
  RESTRICTED_SECRET: 3,
};

const ROLE_MAX_CLASSIFICATION: Record<OperatorRole, DataClassificationLevel> = {
  VIEWER: 'INTERNAL',
  SYSTEM_AGENT: 'PUBLIC',
  RESEARCHER: 'INTERNAL',
  QUANT_ANALYST: 'INTERNAL',
  TRADER: 'CONFIDENTIAL',
  RISK_OFFICER: 'CONFIDENTIAL',
  ADMIN: 'CONFIDENTIAL',
  MASTER_ADMIN: 'RESTRICTED_SECRET',
  OWNER: 'RESTRICTED_SECRET',
};

export class DataClassification {
  public classifyResource(resourceName: string): DataClassificationLevel {
    const lower = resourceName.toLowerCase();
    if (
      lower.includes('vault') ||
      lower.includes('kek') ||
      lower.includes('signing') ||
      lower.includes('mfa') ||
      lower.includes('passwordhash') ||
      lower.includes('auth-state') ||
      lower.includes('privatekey')
    ) {
      return 'RESTRICTED_SECRET';
    }
    if (
      lower.includes('ledger') ||
      lower.includes('audit') ||
      lower.includes('cash') ||
      lower.includes('order') ||
      lower.includes('broker') ||
      lower.includes('ura')
    ) {
      return 'CONFIDENTIAL';
    }
    if (
      lower.includes('quant') ||
      lower.includes('strategy') ||
      lower.includes('telemetry') ||
      lower.includes('research')
    ) {
      return 'INTERNAL';
    }
    return 'PUBLIC';
  }

  public isAuthorized(
    role: OperatorRole | string | null | undefined,
    level: DataClassificationLevel
  ): boolean {
    if (!role || !(role in ROLE_MAX_CLASSIFICATION)) {
      return level === 'PUBLIC';
    }
    const maxLevel = ROLE_MAX_CLASSIFICATION[role as OperatorRole];
    return CLASSIFICATION_RANK[maxLevel] >= CLASSIFICATION_RANK[level];
  }
}
