// Pure Domain Layer — Master Administration System (MAS) & Autonomy Governance (L0–L5)
// Implements 10 Canonical MAS Modules, MasterAdministrator profile,
// AdministrativeAction Maker-Checker FSM (blocking self-approval & enforcing MFA step-up),
// immutable SystemConfigurationVersion ledger, and Phase-2 Live-Execution Lock.

import { sha256Hex } from './auditChain.ts';
import { enforceSeparationOfDuties, type OperatorRole } from './authSecurity.ts';

export const MAS_MODULE_IDS = [
  'OWNERSHIP_AUTHORITY',
  'IDENTITY_ACCESS',
  'USER_ADMIN',
  'SYSTEM_CONFIG',
  'SECURITY_GOVERNANCE',
  'INTEGRATION_MGMT',
  'OPERATIONAL_CONTROL',
  'AUDIT_COMPLIANCE',
  'RECOVERY_CONTINUITY',
  'GOVERNANCE_POLICY',
] as const;

export type MasModuleId = (typeof MAS_MODULE_IDS)[number];

export interface MasModuleDescriptor {
  moduleId: MasModuleId;
  title: string;
  responsibility: string;
  requiresDualControl: boolean;
  requiresStepUpMfa: boolean;
}

export const MAS_MODULE_CATALOG: readonly MasModuleDescriptor[] = [
  {
    moduleId: 'OWNERSHIP_AUTHORITY',
    title: '01. Ownership & Authority',
    responsibility: 'Canonical Bootstrap Owner record, succession policy & fiduciary lock.',
    requiresDualControl: true,
    requiresStepUpMfa: true,
  },
  {
    moduleId: 'IDENTITY_ACCESS',
    title: '02. Identity & Access Management',
    responsibility: '7 canonical RBAC roles, MFA enrollment & tenant boundary enforcement.',
    requiresDualControl: false,
    requiresStepUpMfa: true,
  },
  {
    moduleId: 'USER_ADMIN',
    title: '03. User & Role Administration',
    responsibility: 'Operator provisioning, role grants/revocations & suspended seat audits.',
    requiresDualControl: true,
    requiresStepUpMfa: true,
  },
  {
    moduleId: 'SYSTEM_CONFIG',
    title: '04. System Configuration Ledger',
    responsibility: 'Versioned, rollback-capable parameter snapshots (risk, ARATE, CIEE, GMOS).',
    requiresDualControl: true,
    requiresStepUpMfa: false,
  },
  {
    moduleId: 'SECURITY_GOVERNANCE',
    title: '05. Security & Key Governance',
    responsibility: 'ECDSA-P256 Risk Guardian signer rotation, nonce ledger & secret redaction.',
    requiresDualControl: true,
    requiresStepUpMfa: true,
  },
  {
    moduleId: 'INTEGRATION_MGMT',
    title: '06. Broker & Venue Integration',
    responsibility: 'IBKR primary institutional rail, OANDA/Alpaca secondary & Uganda compliance policy.',
    requiresDualControl: false,
    requiresStepUpMfa: false,
  },
  {
    moduleId: 'OPERATIONAL_CONTROL',
    title: '07. Operational & Kill-Switch Control',
    responsibility: 'L0–L5 Autonomy ladder, Global Kill Switch FSM & Safe Mode emergency freeze.',
    requiresDualControl: true,
    requiresStepUpMfa: true,
  },
  {
    moduleId: 'AUDIT_COMPLIANCE',
    title: '08. Audit & URA Tax Compliance',
    responsibility: 'Tamper-evident SHA-256 log verification & URA UGX/EAT tax export.',
    requiresDualControl: false,
    requiresStepUpMfa: false,
  },
  {
    moduleId: 'RECOVERY_CONTINUITY',
    title: '09. Recovery & Business Continuity',
    responsibility: 'Durable disk state restore, chaos drill gates & outbox dead-letter recovery.',
    requiresDualControl: true,
    requiresStepUpMfa: true,
  },
  {
    moduleId: 'GOVERNANCE_POLICY',
    title: '10. Governance & Maker-Checker Policy',
    responsibility: 'Separation-of-duties enforcement, live capital lock & strategy promotion gates.',
    requiresDualControl: true,
    requiresStepUpMfa: true,
  },
];

export type AutonomyLevel =
  | 'L0_SHADOW_PAPER'
  | 'L1_ASSISTED_COPILOT'
  | 'L2_GUARDED_PAPER_AUTO'
  | 'L3_SUPERVISED_LIVE'
  | 'L4_BOUNDED_AUTO_LIVE'
  | 'L5_FULL_AUTONOMOUS';

export const AUTONOMY_LEVEL_ORDER: readonly AutonomyLevel[] = [
  'L0_SHADOW_PAPER',
  'L1_ASSISTED_COPILOT',
  'L2_GUARDED_PAPER_AUTO',
  'L3_SUPERVISED_LIVE',
  'L4_BOUNDED_AUTO_LIVE',
  'L5_FULL_AUTONOMOUS',
];

export interface MasterAdministratorProfile {
  ownerId: string;
  fullName: string;
  email: string;
  role: OperatorRole;
  jurisdiction: string;
  timezone: 'Africa/Kampala (EAT UTC+3)';
  establishedAtIso: string;
  dualControlEnforced: boolean;
}

export type AdminActionType =
  | 'AUTONOMY_CHANGE'
  | 'POLICY_CHANGE'
  | 'SECURITY_GOVERNANCE'
  | 'OWNERSHIP_TRANSFER'
  | 'SYSTEM_CONFIG_UPDATE'
  | 'USER_ROLE_CHANGE'
  | 'INTEGRATION_CHANGE'
  | 'RECOVERY_DRILL';

export type AdminActionStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXECUTED'
  | 'FAILED';

export interface AdministrativeAction {
  actionId: string;
  moduleId: MasModuleId;
  actionType: AdminActionType;
  summary: string;
  payload: Record<string, unknown>;
  requesterUid: string;
  requesterEmail: string;
  requesterRole: OperatorRole;
  requiresStepUpMfa: boolean;
  status: AdminActionStatus;
  createdAtIso: string;
  approverUid?: string;
  approverEmail?: string;
  approverRole?: OperatorRole;
  reviewedAtIso?: string;
  reviewNote?: string;
  executedAtIso?: string;
  auditDigestSha256: string;
}

export interface SystemConfigurationVersion {
  versionNumber: number;
  configId: string;
  createdAtIso: string;
  authoredBy: string;
  approvedBy: string;
  summary: string;
  settings: {
    autonomyLevel: AutonomyLevel;
    liveTradingEnabled: boolean;
    maxCostRatio: number;
    fractionalKellyCap: number;
    minEceThreshold: number;
    minDsrThreshold: number;
    p2pMobileMoneyProhibited: boolean;
    primaryBrokerRail: 'IBKR';
  };
  checksumSha256: string;
}

export interface MasGovernanceState {
  masterAdmin: MasterAdministratorProfile;
  autonomyLevel: AutonomyLevel;
  phaseCeiling: 'L2_GUARDED_PAPER_AUTO';
  liveTradingEnabled: boolean;
  liveLockReason: string;
  actions: AdministrativeAction[];
  configVersions: SystemConfigurationVersion[];
}

const STEP_UP_MFA_ACTION_TYPES = new Set<AdminActionType>([
  'AUTONOMY_CHANGE',
  'POLICY_CHANGE',
  'SECURITY_GOVERNANCE',
  'OWNERSHIP_TRANSFER',
]);

export function requiresStepUpMfaForAction(actionType: AdminActionType): boolean {
  return STEP_UP_MFA_ACTION_TYPES.has(actionType);
}

export function createInitialMasGovernanceState(nowIso: string = new Date().toISOString()): MasGovernanceState {
  const initialSettings: SystemConfigurationVersion['settings'] = {
    autonomyLevel: 'L0_SHADOW_PAPER',
    liveTradingEnabled: false,
    maxCostRatio: 0.10,
    fractionalKellyCap: 0.25,
    minEceThreshold: 0.05,
    minDsrThreshold: 0.95,
    p2pMobileMoneyProhibited: true,
    primaryBrokerRail: 'IBKR',
  };

  const checksumSha256 = `0x${sha256Hex(JSON.stringify(initialSettings))}`;

  return {
    masterAdmin: {
      ownerId: 'OWNER-BOOTSTRAP-001',
      fullName: 'ATLAS Primary Owner',
      email: 'owner@atlas.local',
      role: 'OWNER',
      jurisdiction: 'Uganda (BoU / CMA / URA EAT UTC+3)',
      timezone: 'Africa/Kampala (EAT UTC+3)',
      establishedAtIso: nowIso,
      dualControlEnforced: true,
    },
    autonomyLevel: 'L0_SHADOW_PAPER',
    phaseCeiling: 'L2_GUARDED_PAPER_AUTO',
    liveTradingEnabled: false,
    liveLockReason:
      'Phase 2 Hard Safety Lock: ATLAS_LIVE_TRADING_ENABLED="false". Real-capital execution (L3–L5) requires explicit Phase 3 sign-off and hardware dual-control.',
    actions: [],
    configVersions: [
      {
        versionNumber: 1,
        configId: `CFG-V1-${checksumSha256.slice(2, 8).toUpperCase()}`,
        createdAtIso: nowIso,
        authoredBy: 'Mutyabule Faishari (OWNER)',
        approvedBy: 'ATLAS_GENESIS_POLICY',
        summary: 'Initial Phase 2 governance baseline (L0 Shadow/Paper, IBKR Primary Rail, cR <= 0.10)',
        settings: initialSettings,
        checksumSha256,
      },
    ],
  };
}

export function proposeAdministrativeAction(
  state: MasGovernanceState,
  input: {
    moduleId: MasModuleId;
    actionType: AdminActionType;
    summary: string;
    payload?: Record<string, unknown>;
    requesterUid: string;
    requesterEmail: string;
    requesterRole: OperatorRole;
    nowIso?: string;
  }
): { state: MasGovernanceState; action: AdministrativeAction } {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const payload = input.payload ?? {};
  const auditDigestSha256 = `0x${sha256Hex(
    `${input.moduleId}|${input.actionType}|${input.requesterUid}|${nowIso}|${JSON.stringify(payload)}`
  )}`;
  const action: AdministrativeAction = {
    actionId: `ACT-${auditDigestSha256.slice(2, 10).toUpperCase()}`,
    moduleId: input.moduleId,
    actionType: input.actionType,
    summary: input.summary,
    payload,
    requesterUid: input.requesterUid,
    requesterEmail: input.requesterEmail,
    requesterRole: input.requesterRole,
    requiresStepUpMfa: requiresStepUpMfaForAction(input.actionType),
    status: 'PENDING',
    createdAtIso: nowIso,
    auditDigestSha256,
  };

  return {
    state: {
      ...state,
      actions: [action, ...state.actions].slice(0, 100),
    },
    action,
  };
}

export function reviewAdministrativeAction(
  state: MasGovernanceState,
  input: {
    actionId: string;
    decision: 'APPROVE' | 'REJECT';
    approverUid: string;
    approverEmail: string;
    approverRole: OperatorRole;
    stepUpMfaVerified: boolean;
    reviewNote?: string;
    nowIso?: string;
  }
): {
  ok: boolean;
  code:
    | 'OK'
    | 'NOT_FOUND'
    | 'ALREADY_REVIEWED'
    | 'SELF_APPROVAL_BLOCKED'
    | 'MFA_STEP_UP_REQUIRED'
    | 'PHASE2_LIVE_LOCKED';
  error?: string;
  action?: AdministrativeAction;
  state: MasGovernanceState;
} {
  const idx = state.actions.findIndex((a) => a.actionId === input.actionId);
  if (idx < 0) {
    return { ok: false, code: 'NOT_FOUND', error: `Action ${input.actionId} not found`, state };
  }
  const existing = state.actions[idx];
  if (existing.status !== 'PENDING') {
    return {
      ok: false,
      code: 'ALREADY_REVIEWED',
      error: `Action ${input.actionId} is already in terminal/reviewed state ${existing.status}`,
      state,
    };
  }

  // Strictly block self-approval in MAS maker-checker (no solo-owner bypass here)
  const sod = enforceSeparationOfDuties({
    creatorId: existing.requesterUid,
    approverId: input.approverUid,
    action: `${existing.actionType} (${existing.actionId})`,
    allowSoloOwnerOverride: false,
  });
  if (!sod.allowed) {
    return {
      ok: false,
      code: 'SELF_APPROVAL_BLOCKED',
      error: sod.reason,
      state,
    };
  }

  if (existing.requiresStepUpMfa && !input.stepUpMfaVerified) {
    return {
      ok: false,
      code: 'MFA_STEP_UP_REQUIRED',
      error: `Privileged MAS action ${existing.actionType} requires verified step-up MFA.`,
      state,
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  if (input.decision === 'REJECT') {
    const rejected: AdministrativeAction = {
      ...existing,
      status: 'REJECTED',
      approverUid: input.approverUid,
      approverEmail: input.approverEmail,
      approverRole: input.approverRole,
      reviewedAtIso: nowIso,
      reviewNote: input.reviewNote ?? 'Rejected under maker-checker governance',
    };
    const nextActions = [...state.actions];
    nextActions[idx] = rejected;
    return { ok: true, code: 'OK', action: rejected, state: { ...state, actions: nextActions } };
  }

  // Check Phase 2 hard ceiling on AUTONOMY_CHANGE payloads
  if (existing.actionType === 'AUTONOMY_CHANGE') {
    const targetLevel = String(existing.payload.targetAutonomyLevel ?? '');
    if (
      targetLevel === 'L3_SUPERVISED_LIVE' ||
      targetLevel === 'L4_BOUNDED_AUTO_LIVE' ||
      targetLevel === 'L5_FULL_AUTONOMOUS'
    ) {
      return {
        ok: false,
        code: 'PHASE2_LIVE_LOCKED',
        error: `Autonomy level ${targetLevel} is hard-locked during Phase 2 (ceiling=${state.phaseCeiling}, ATLAS_LIVE_TRADING_ENABLED=false).`,
        state,
      };
    }
  }

  let nextAutonomy = state.autonomyLevel;
  if (
    existing.actionType === 'AUTONOMY_CHANGE' &&
    typeof existing.payload.targetAutonomyLevel === 'string' &&
    AUTONOMY_LEVEL_ORDER.includes(existing.payload.targetAutonomyLevel as AutonomyLevel)
  ) {
    nextAutonomy = existing.payload.targetAutonomyLevel as AutonomyLevel;
  }

  const executed: AdministrativeAction = {
    ...existing,
    status: 'EXECUTED',
    approverUid: input.approverUid,
    approverEmail: input.approverEmail,
    approverRole: input.approverRole,
    reviewedAtIso: nowIso,
    executedAtIso: nowIso,
    reviewNote: input.reviewNote ?? 'Approved & executed under maker-checker dual control',
  };

  const nextActions = [...state.actions];
  nextActions[idx] = executed;

  return {
    ok: true,
    code: 'OK',
    action: executed,
    state: {
      ...state,
      autonomyLevel: nextAutonomy,
      actions: nextActions,
    },
  };
}

export function evaluateAutonomyChangeGuard(params: {
  targetLevel: AutonomyLevel;
  liveTradingRequested?: boolean;
  envLiveTradingEnabled?: boolean;
  stepUpMfaVerified?: boolean;
}): {
  allowed: boolean;
  code: 'OK' | 'PHASE2_LIVE_LOCKED' | 'MFA_STEP_UP_REQUIRED';
  reason: string;
} {
  if (!params.stepUpMfaVerified) {
    return {
      allowed: false,
      code: 'MFA_STEP_UP_REQUIRED',
      reason: 'Autonomy level transitions require verified step-up MFA.',
    };
  }
  const isLiveTier =
    params.targetLevel === 'L3_SUPERVISED_LIVE' ||
    params.targetLevel === 'L4_BOUNDED_AUTO_LIVE' ||
    params.targetLevel === 'L5_FULL_AUTONOMOUS';
  if (isLiveTier || params.liveTradingRequested) {
    return {
      allowed: false,
      code: 'PHASE2_LIVE_LOCKED',
      reason:
        'Phase 2 Live-Execution Lock: L3–L5 live autonomy and ATLAS_LIVE_TRADING_ENABLED=true are blocked pending Phase 3 sign-off.',
    };
  }
  return {
    allowed: true,
    code: 'OK',
    reason: `Paper/Shadow autonomy transition to ${params.targetLevel} permitted within Phase 2 L0–L2 envelope.`,
  };
}

function isLiveAutonomyTier(level: AutonomyLevel): boolean {
  return (
    level === 'L3_SUPERVISED_LIVE' ||
    level === 'L4_BOUNDED_AUTO_LIVE' ||
    level === 'L5_FULL_AUTONOMOUS'
  );
}

export function appendSystemConfigVersion(
  state: MasGovernanceState,
  input: {
    authoredBy: string;
    approvedBy: string;
    summary: string;
    patch: Partial<SystemConfigurationVersion['settings']>;
    allowPhase3LivePromotion?: boolean;
    nowIso?: string;
  }
): { state: MasGovernanceState; version: SystemConfigurationVersion } {
  const latest = state.configVersions[0];
  const baseSettings: SystemConfigurationVersion['settings'] = latest?.settings ?? {
    autonomyLevel: state.autonomyLevel,
    liveTradingEnabled: false,
    maxCostRatio: 0.1,
    fractionalKellyCap: 0.25,
    minEceThreshold: 0.05,
    minDsrThreshold: 0.95,
    p2pMobileMoneyProhibited: true,
    primaryBrokerRail: 'IBKR',
  };
  const requestedAutonomy = input.patch.autonomyLevel ?? baseSettings.autonomyLevel;
  const safeFallbackAutonomy: AutonomyLevel = isLiveAutonomyTier(baseSettings.autonomyLevel)
    ? 'L2_GUARDED_PAPER_AUTO'
    : baseSettings.autonomyLevel;
  const effectiveAutonomy: AutonomyLevel =
    isLiveAutonomyTier(requestedAutonomy) && input.allowPhase3LivePromotion !== true
      ? safeFallbackAutonomy
      : requestedAutonomy;

  const nextSettings: SystemConfigurationVersion['settings'] = {
    ...baseSettings,
    ...input.patch,
    autonomyLevel: effectiveAutonomy,
    maxCostRatio:
      typeof input.patch.maxCostRatio === 'number' && Number.isFinite(input.patch.maxCostRatio) && input.patch.maxCostRatio > 0
        ? Math.min(0.25, input.patch.maxCostRatio)
        : baseSettings.maxCostRatio,
    fractionalKellyCap:
      typeof input.patch.fractionalKellyCap === 'number' && Number.isFinite(input.patch.fractionalKellyCap) && input.patch.fractionalKellyCap > 0
        ? Math.min(0.25, input.patch.fractionalKellyCap)
        : baseSettings.fractionalKellyCap,
    minEceThreshold:
      typeof input.patch.minEceThreshold === 'number' && Number.isFinite(input.patch.minEceThreshold) && input.patch.minEceThreshold > 0
        ? Math.min(0.1, input.patch.minEceThreshold)
        : baseSettings.minEceThreshold,
    minDsrThreshold:
      typeof input.patch.minDsrThreshold === 'number' && Number.isFinite(input.patch.minDsrThreshold) && input.patch.minDsrThreshold > 0
        ? Math.min(0.999, input.patch.minDsrThreshold)
        : baseSettings.minDsrThreshold,
    // Hard Phase 2 safety invariant: cannot enable liveTradingEnabled via config version
    liveTradingEnabled: false,
    p2pMobileMoneyProhibited: true,
    primaryBrokerRail: 'IBKR',
  };
  const versionNumber = (latest?.versionNumber ?? 0) + 1;
  const checksumSha256 = `0x${sha256Hex(JSON.stringify(nextSettings))}`;
  const version: SystemConfigurationVersion = {
    versionNumber,
    configId: `CFG-V${versionNumber}-${checksumSha256.slice(2, 8).toUpperCase()}`,
    createdAtIso: input.nowIso ?? new Date().toISOString(),
    authoredBy: input.authoredBy,
    approvedBy: input.approvedBy,
    summary: input.summary,
    settings: nextSettings,
    checksumSha256,
  };

  return {
    state: {
      ...state,
      autonomyLevel: nextSettings.autonomyLevel,
      configVersions: [version, ...state.configVersions].slice(0, 50),
    },
    version,
  };
}
