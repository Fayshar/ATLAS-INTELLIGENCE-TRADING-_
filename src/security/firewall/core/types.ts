import type { AtlasPermission, OperatorRole } from '../../../domain/authSecurity.ts';
import type { AuthenticatedPrincipal } from '../../../lib/serverAuth.ts';

export type FirewallDecision = 'ALLOW' | 'DENY' | 'QUARANTINE' | 'ESCALATE';

export type ThreatSeverity = 'INFORMATIONAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SystemSecurityState =
  | 'NOMINAL'
  | 'DEGRADED'
  | 'WARNING'
  | 'UNDER_ATTACK'
  | 'CONTAINMENT'
  | 'RECOVERY_REQUIRED'
  | 'HALTED';

export type ThreatCategory =
  | 'BRUTE_FORCE_AUTH'
  | 'CREDENTIAL_STUFFING'
  | 'SUSPICIOUS_LOGIN_PATTERN'
  | 'SESSION_HIJACKING_INDICATOR'
  | 'PRIVILEGE_ESCALATION'
  | 'API_ABUSE'
  | 'RATE_LIMIT_VIOLATION'
  | 'MALICIOUS_PAYLOAD'
  | 'PROMPT_INJECTION'
  | 'AI_TOOL_MISUSE'
  | 'UNAUTHORIZED_DB_ACCESS'
  | 'DATA_EXFILTRATION'
  | 'BROKER_CONNECTION_ANOMALY'
  | 'SUSPICIOUS_FINANCIAL_OP'
  | 'AUDIT_CHAIN_FAILURE'
  | 'UNAUTHORIZED_SECURITY_CONFIG'
  | 'UNEXPECTED_SERVICE_COMM';

export type DataClassificationLevel =
  | 'PUBLIC'
  | 'INTERNAL'
  | 'CONFIDENTIAL'
  | 'RESTRICTED_SECRET';

export type ServiceKind =
  | 'AI_AGENT'
  | 'WORKER'
  | 'BROKER_ADAPTER'
  | 'ORCHESTRATOR'
  | 'CONTROL_PLANE'
  | 'HUMAN_SESSION';

export interface VerifiedServiceIdentity {
  serviceId: string;
  serviceKind: ServiceKind;
  allowedScopes: string[];
  maxAuthority: 'READ_ONLY' | 'ADVISORY_ONLY' | 'SCOPED_EXECUTION' | 'RISK_GUARDIAN' | 'ADMIN';
  issuedAtMs: number;
  expiresAtMs: number;
  nonce: string;
  signatureValid: boolean;
}

export interface PolicyDocument {
  policyId: string;
  fileName: string;
  version: string;
  defaultDecision: FirewallDecision;
  sha256: string;
  parsed: Record<string, unknown>;
}

export interface PolicyManifestSnapshot {
  version: string;
  manifestHash: string;
  loadedAtIso: string;
  valid: boolean;
  tampered: boolean;
  errorReason?: string;
  policies: Record<string, PolicyDocument>;
}

export interface SecurityDecisionPayload {
  requestId: string;
  actorIdentity: string;
  serviceIdentity: string;
  requestedOperation: string;
  targetResource: string;
  policyVersion: string;
  securityDecision: FirewallDecision;
  reasonCode: string;
  timestamp: string;
  correlationId: string;
  evidenceReferences: string[];
  stageTrace: Array<{
    stage: number;
    name: string;
    passed: boolean;
    decision: FirewallDecision;
    reasonCode: string;
  }>;
  riskScore: number;
  httpStatus: number;
}

export interface FirewallEvaluationRequest {
  requestId?: string;
  correlationId?: string;
  method: string;
  path: string;
  operation: string;
  targetResource: string;
  ipAddress: string;
  userAgent?: string;
  origin?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  query?: Record<string, unknown>;
  token?: string | null;
  principal?: AuthenticatedPrincipal | null;
  serviceToken?: string | null;
  requiredPermission?: AtlasPermission;
  requiredMfa?: boolean;
  mfaVerified?: boolean;
  requiredClassification?: DataClassificationLevel;
  requestedTool?: string;
  targetOrgId?: string;
  creatorActorId?: string;
  isPublicRoute?: boolean;
  isAutonomousCaller?: boolean;
  environment?: 'SANDBOX_PAPER' | 'LIVE_PRODUCTION';
  autonomyLevel?: string;
  bypassValidationFailure?: boolean;
}

export interface SecurityEventInput {
  category: ThreatCategory;
  severity: ThreatSeverity;
  actorIdentity: string;
  serviceIdentity?: string;
  ipAddress?: string;
  targetResource: string;
  reasonCode: string;
  summary: string;
  correlationId?: string;
  evidence?: Record<string, unknown>;
  verifiedSignal?: boolean;
}

export interface SecurityEventRecord extends SecurityEventInput {
  eventId: string;
  timestamp: string;
  riskPoints: number;
}

export interface QuarantineRecord {
  quarantineId: string;
  scopeType: 'ACTOR' | 'SESSION' | 'IP' | 'AGENT' | 'COMPONENT';
  targetId: string;
  reasonCode: string;
  severity: ThreatSeverity;
  createdAtIso: string;
  expiresAtMs: number | null;
  active: boolean;
  requiresHumanApprovalToRelease: boolean;
  releasedAtIso?: string;
  releasedBy?: string;
  secondApprover?: string;
}

export interface SecurityIncidentRecord {
  incidentId: string;
  category: ThreatCategory;
  severity: ThreatSeverity;
  status: 'OPEN' | 'CONTAINED' | 'RECOVERY_PENDING' | 'RESOLVED';
  actorIdentity: string;
  targetResource: string;
  summary: string;
  detectedAtIso: string;
  containedAtIso?: string;
  resolvedAtIso?: string;
  evidenceReferences: string[];
  correlationId: string;
  containmentActions: string[];
}

export interface UsfPolicyEvaluationContext {
  request: FirewallEvaluationRequest;
  principal: AuthenticatedPrincipal | null;
  serviceIdentity: VerifiedServiceIdentity | null;
  securityState: SystemSecurityState;
  requiredPermission?: AtlasPermission;
  requiredRoleAllowlist?: OperatorRole[];
  requiredClassification?: DataClassificationLevel;
  mfaVerified: boolean;
  payloadRiskFlags: string[];
  ipRiskScore: number;
  quarantined: boolean;
}
