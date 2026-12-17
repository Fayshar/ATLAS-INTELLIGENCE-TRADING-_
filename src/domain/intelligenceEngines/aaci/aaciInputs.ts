export type { AaciTelemetryAggregationInput } from '../../aaciEngine.ts';
export type {
  AaciAgentDefinition,
  AaciAgentId,
  AaciContextSnapshot,
  AaciPredictiveAlert,
  AaciRecommendation,
  AaciSituationAssessment,
} from '../../aaciContracts.ts';

export interface AaciSupervisorSweepInput {
  nowMs?: number;
  symbol: string;
  timeframe: string;
  operatingMode: string;
  autopilotEnabled: boolean;
  autopilotCycles: number;
  autopilotBuysTotal: number;
  autopilotSellsTotal: number;
  autopilotSignalExitsTotal: number;
  lastAutopilotCycleMs: number;
  workingOrdersCount: number;
  openPositionsCount: number;
  killSwitchActive: boolean;
  killSwitchState: string;
  gatesPassedCount: number;
  totalGatesCount: number;
  liveTradingAllowed: boolean;
  liveTradingLockReason: string;
  auditChainValid: boolean;
  auditCheckedEventsCount: number;
  outboxPendingCount: number;
  outboxDeadLetterCount: number;
  connectedBrokersCount: number;
  totalBrokersCount: number;
  openDriftCount: number;
  unknownOrdersCount: number;
  equityUsd: number;
  equityUgx: number;
  dailyPnlUsd: number;
  drawdownPct: number;
  calibrationPassed: boolean;
  ece: number;
  volatilityShockGuardActive: boolean;
  aiConfigured: boolean;
  aiLastExecutionStatus: string;
  probesHealthy: boolean;
  degradedProbes: string[];
}
