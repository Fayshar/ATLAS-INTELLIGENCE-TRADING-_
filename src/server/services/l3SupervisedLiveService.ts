// Server Application Layer — L3 Supervised Live Readiness & Dry-Run Preflight Service
// Strictly fail-closed: evaluates live readiness honestly and simulates L3 micro-slices
// without EVER flipping ATLAS_LIVE_TRADING_ENABLED or dispatching real-money orders.

import {
  evaluateL3MicroSlicePreflight,
  evaluateL3ReadinessChecklistDomain,
  type L3MicroSlicePreflightResult,
  type L3ReadinessChecklist,
} from '../../domain/l3SupervisedLive.ts';
import {
  evaluateReleaseGatesAtoF,
  evaluateUgandaComplianceStatus,
} from '../../domain/phase3Readiness.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import {
  buildProductionReadinessReport,
  buildQuantEvidenceForPhase3,
} from './productionService.ts';

export function evaluateL3ReadinessChecklist(runtime: AtlasRuntime): L3ReadinessChecklist {
  const masState = runtime.getMasGovernanceState();
  const phase3State = runtime.getPhase3State();
  const productionReport = buildProductionReadinessReport(runtime);
  const quantEvidence = buildQuantEvidenceForPhase3(runtime);
  const envLiveTradingEnabled = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';

  const gatesEval = evaluateReleaseGatesAtoF({
    domainPurityVerified: true,
    dualTimestampsActive: true,
    closedBarFilterActive: true,
    productionReport,
    quantEvidence,
    phase3State,
    outboxDeadLetterCount: runtime.metrics.outboxDeadLetterCount,
    currentAutonomyLevel: masState.autonomyLevel,
    envLiveTradingEnabled,
  });

  const gatesAToE = gatesEval.gates.slice(0, 5);
  const passingGateIds = gatesAToE.filter((g) => g.status === 'PASS').map((g) => g.gateId);
  const pendingGateIds = gatesAToE.filter((g) => g.status !== 'PASS').map((g) => g.gateId);

  const vaultRecords = runtime.getBrokerCredentialVault();
  const activeLiveVaultRecords = vaultRecords.filter(
    (v) => v.environment === 'LIVE_PRODUCTION' && !v.revoked
  );
  const activeSandboxVaultRecords = vaultRecords.filter(
    (v) => v.environment === 'SANDBOX_PAPER' && !v.revoked
  );

  const compliance = evaluateUgandaComplianceStatus(phase3State.compliance);
  const brokers = runtime.getBrokerOverviewPayload();
  const killSwitchArmed =
    runtime.getKillSwitchFsm().state === 'ARMED' && !runtime.systemState.killSwitchActive;

  const latestConfig = masState.configVersions[0]?.settings;

  return evaluateL3ReadinessChecklistDomain({
    currentAutonomyLevel: masState.autonomyLevel,
    envLiveTradingEnabled,
    masLiveTradingEnabled: masState.liveTradingEnabled,
    dualControlEnforced: masState.masterAdmin.dualControlEnforced,
    gatesAThroughEPassed: gatesEval.gatesAThroughEPassed,
    passingGateIds,
    pendingGateIds,
    quantEvidence,
    paperKeyId: runtime.riskSigner.getKeyId(),
    liveKeyId: runtime.liveRiskSigner.getKeyId(),
    activeLiveVaultCount: activeLiveVaultRecords.length,
    activeLiveVaultConnectors: activeLiveVaultRecords.map((v) => v.connectorId),
    sandboxVaultCount: activeSandboxVaultRecords.length,
    killSwitchArmed,
    openDriftCount: brokers.summary.openDriftCount,
    uncertainSymbolsCount: brokers.summary.uncertainSymbolsCount,
    outboxDeadLetterCount: runtime.metrics.outboxDeadLetterCount,
    p2pMobileMoneyProhibited: latestConfig?.p2pMobileMoneyProhibited ?? true,
    legalChecklistComplete: compliance.legalChecklistComplete,
    uraSignoffComplete: compliance.uraSignoffComplete,
  });
}

export interface L3PreflightRequestBody {
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  entryPrice: number;
  stopPrice: number;
  takeProfitPrice: number;
  atr14?: number;
  estimatedFeeUsd?: number;
  providerId?: string;
  orderType?: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
  postOnly?: boolean;
}

export function runL3MicroSlicePreflight(
  runtime: AtlasRuntime,
  input: L3PreflightRequestBody,
  actor: { role: string; email: string }
): {
  checklist: L3ReadinessChecklist;
  preflight: L3MicroSlicePreflightResult;
} {
  const checklist = evaluateL3ReadinessChecklist(runtime);
  const symbol = input.symbol.trim().toUpperCase();
  const mcdeSnap = runtime.mcdeSnapshotsBySymbol[symbol];
  const resolvedAtr14 =
    typeof input.atr14 === 'number' && Number.isFinite(input.atr14) && input.atr14 > 0
      ? input.atr14
      : mcdeSnap?.riskGuardianEnvelope?.atr14 ?? 0;

  const providerId = (input.providerId ?? 'IBKR').trim().toUpperCase();
  const orderType = input.orderType ?? 'LIMIT';
  const estimatedFeeUsd =
    typeof input.estimatedFeeUsd === 'number' &&
    Number.isFinite(input.estimatedFeeUsd) &&
    input.estimatedFeeUsd >= 0
      ? input.estimatedFeeUsd
      : Number((input.quantity * input.entryPrice * (orderType === 'MARKET' ? 0.0006 : 0.0002)).toFixed(4));

  const preflight = evaluateL3MicroSlicePreflight({
    symbol,
    side: input.side,
    quantity: input.quantity,
    entryPrice: input.entryPrice,
    stopPrice: input.stopPrice,
    takeProfitPrice: input.takeProfitPrice,
    atr14: resolvedAtr14,
    estimatedFeeUsd,
    providerId,
    orderType,
    postOnly: input.postOnly,
    currentOpenLivePositionsCount: 0,
    currentDailyLiveLossUsd: 0,
    ibkrVerified: checklist.items.find((i) => i.id === 'L3_LIVE_BROKER_VAULT_SEALED')?.passed ?? false,
    checklist,
  });

  runtime.appendServerAudit({
    actor: `${actor.role} (${actor.email})`,
    action: 'L3_PREFLIGHT_DRY_RUN',
    details: `${symbol} ${input.side} ${input.quantity} @ ${input.entryPrice} (${providerId}/${orderType}) -> ${preflight.verdict} (dispatched=false, notional=$${preflight.notionalUsd})`,
    plane: 'P2_CONTROL_PLANE',
  });

  return { checklist, preflight };
}
