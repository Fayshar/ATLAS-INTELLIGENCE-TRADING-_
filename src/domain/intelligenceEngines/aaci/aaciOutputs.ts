import type { AaciSeverity } from '../../aaciContracts.ts';

export type AaciSupervisorPlaneStatus = 'NOMINAL' | 'DEGRADED' | 'CRITICAL';

export interface AaciSupervisorPlaneReport {
  plane:
    | 'AUTONOMOUS_EXECUTION'
    | 'RISK_GUARDIAN'
    | 'MARKET_INTELLIGENCE'
    | 'BROKER_ADAPTERS'
    | 'INFRASTRUCTURE_OUTBOX'
    | 'TREASURY_LEDGER'
    | 'AI_ENGINE';
  status: AaciSupervisorPlaneStatus;
  summary: string;
  metrics: Record<string, string | number | boolean>;
}

export interface AaciSupervisorAnomaly {
  code: string;
  severity: AaciSeverity;
  plane: AaciSupervisorPlaneReport['plane'];
  message: string;
  recommendedAction: string;
}

export interface AaciSupervisorHealthSummary {
  reportId: string;
  capturedAtUtc: string;
  capturedAtEat: string;
  postureScore: number;
  overallStatus: AaciSupervisorPlaneStatus;
  planes: AaciSupervisorPlaneReport[];
  anomalies: AaciSupervisorAnomaly[];
  deterministicBriefing: string;
  telemetryDigest: string;
  telemetryFacts: string[];
}

export interface AaciSupervisorBriefing {
  briefingId: string;
  capturedAtUtc: string;
  capturedAtEat: string;
  postureScore: number;
  overallStatus: AaciSupervisorPlaneStatus;
  headline: string;
  narrative: string;
  provider: 'google-genai' | 'atlas-deterministic-fallback';
  modelUsed: string;
  executionStatus: 'LIVE_GEMINI_VERIFIED' | 'DETERMINISTIC_FALLBACK';
  isFallback: boolean;
  fallbackReason: string | null;
  latencyMs: number;
  anomalies: AaciSupervisorAnomaly[];
  planes: AaciSupervisorPlaneReport[];
  advisoryOnly: true;
  riskMutationProhibited: true;
}
