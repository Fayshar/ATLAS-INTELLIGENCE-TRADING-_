import type { OperatorRole } from '../../../domain/authSecurity.ts';

export class FinancialOperationGuard {
  public authorizeCashOperation(params: {
    actorId: string;
    actorRole: OperatorRole | string;
    operationType: 'DEPOSIT' | 'WITHDRAWAL' | 'LEDGER_ADJUSTMENT';
    amount: number;
    isAutonomousCaller?: boolean;
    mfaVerified?: boolean;
  }): { allowed: boolean; reasonCode: string } {
    const idLower = (params.actorId || '').toLowerCase();
    const isSyntheticOrAutonomous =
      Boolean(params.isAutonomousCaller) ||
      params.actorRole === 'SYSTEM_AGENT' ||
      idLower.startsWith('sys:') ||
      idLower.includes('@atlas.autonomous');

    if (isSyntheticOrAutonomous) {
      return {
        allowed: false,
        reasonCode: 'CASH_OPERATION_AUTONOMOUS_ACTOR_FORBIDDEN',
      };
    }

    if (!Number.isFinite(params.amount) || params.amount <= 0) {
      return { allowed: false, reasonCode: 'INVALID_FINANCIAL_AMOUNT' };
    }

    const humanAllowedRoles = new Set(['OWNER', 'MASTER_ADMIN', 'ADMIN', 'TRADER', 'RISK_OFFICER']);
    if (!humanAllowedRoles.has(String(params.actorRole))) {
      return { allowed: false, reasonCode: 'FINANCIAL_OP_FORBIDDEN_ROLE' };
    }

    if (params.operationType === 'LEDGER_ADJUSTMENT' && params.actorRole === 'TRADER') {
      return { allowed: false, reasonCode: 'LEDGER_ADJUSTMENT_REQUIRES_ADMIN_OR_RISK' };
    }

    return { allowed: true, reasonCode: 'FINANCIAL_OPERATION_ALLOWED' };
  }
}
