// Pure Domain Layer — Canonical Data Contracts v1.0 & Fundamental Doctrine Extensions
// Zero I/O, Zero Framework Dependencies, Deterministic SHA-256 Digest & Replay Verification

import { sha256Hex } from './auditChain.ts';
import type { MarketRegime, MarketStateSnapshot } from './arateEngine.ts';
import type { AdaptiveArbitrationDecision } from './adaptiveIntelligence.ts';
import type { AtlasEventEnvelope, AtlasEventType, OutboxEventRecord } from './eventOutboxCatalog.ts';
import type { PaperFillRecord, PaperRiskLimits } from './paperTradingEngine.ts';
import type {
  AuthorizationCheckStepResult,
  RiskRejectionRecord,
  ShortLivedAuthorizationToken,
} from './riskAuthorization.ts';
import type { TradeCandidate } from './strategyOrchestrator.ts';
import type {
  DomainEvidenceItem,
  EpistemicStatus,
  EvidenceQualityState,
  IntelligenceDomainId,
  ProvenanceRecord,
  TradeIntelligenceDossier,
  TradingHorizon,
} from './totalMarketIntelligence.ts';
import type { Order } from '../types/atlas.ts';

export type AtlasModuleId =
  | 'MARKET_DATA_PIPELINE'
  | 'ARATE_ENGINE'
  | 'QUANT_ANALYTICS'
  | 'TOTAL_MARKET_INTELLIGENCE'
  | 'FUNDAMENTAL_ANALYSIS'
  | 'ADAPTIVE_ARBITRATION'
  | 'STRATEGY_ORCHESTRATOR'
  | 'RISK_GUARDIAN'
  | 'OMS'
  | 'EXECUTION_GATEWAY'
  | 'RECONCILIATION'
  | 'PERFORMANCE_ATTRIBUTION'
  | 'AUDIT_CHAIN'
  | 'COMMAND_CENTRE';

export type AtlasTradingMode = 'MANUAL' | 'ASSISTED' | 'AUTO';
export type ExecutionEnvironmentMode = 'SIMULATED_PAPER' | 'TESTNET' | 'GUARDED_LIVE_GATED';

// ---------------------------------------------------------------------------
// 0. Canonical Digests & Snapshot Reference
// ---------------------------------------------------------------------------

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const entries = sortedKeys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
  return `{${entries.join(',')}}`;
}

export function canonicalPayloadDigest(payload: unknown): string {
  return `0x${sha256Hex(canonicalJsonStringify(payload))}`;
}

export interface MarketSnapshotRef {
  snapshotId: string;
  instrumentId: string;
  canonicalSymbol: string;
  arateSequence: number;
  capturedAtIso: string;
}

export function buildMarketSnapshotRef(params: {
  instrumentId: string;
  canonicalSymbol: string;
  arateSequence: number;
  capturedAtIso?: string;
}): MarketSnapshotRef {
  const capturedAtIso = params.capturedAtIso ?? new Date().toISOString();
  const digest = sha256Hex(
    `${params.instrumentId}|${params.canonicalSymbol}|${params.arateSequence}|${capturedAtIso}`
  ).slice(0, 10);
  return {
    snapshotId: `SNP-${params.instrumentId.replace(/[^A-Z0-9]/gi, '')}-${params.arateSequence}-${digest.toUpperCase()}`,
    instrumentId: params.instrumentId,
    canonicalSymbol: params.canonicalSymbol,
    arateSequence: params.arateSequence,
    capturedAtIso,
  };
}

// ---------------------------------------------------------------------------
// 1. Canonical Event Envelope & Durable Outbox (v1.0)
// ---------------------------------------------------------------------------

export interface AtlasEventEnvelopeV1<T = Record<string, unknown>>
  extends AtlasEventEnvelope<T> {
  schemaVersion: '1.0';
  sourceModule: AtlasModuleId;
  correlationId: string;
  causationId?: string;
  traceId?: string;
  actorId?: string;
  instrumentId?: string;
  canonicalSymbol?: string;
  snapshotRef?: MarketSnapshotRef;
  payloadDigest: string;
}

export interface OutboxEventRecordV1 extends OutboxEventRecord {
  schemaVersion: '1.0';
  eventId: string;
  correlationId: string;
  idempotencyKey: string;
  envelope: AtlasEventEnvelopeV1;
}

// ---------------------------------------------------------------------------
// 2. Evidence & Provenance Schema (v1.0) + Fundamental Extensions (FAD-001)
// ---------------------------------------------------------------------------

export type FundamentalRole = 'CONTEXT' | 'CONDITIONING' | 'EVENT_RISK' | 'PRIOR';

export type FundamentalLifecycleStatus =
  | 'ACTIVE'
  | 'EXPIRED'
  | 'SUPERSEDED'
  | 'REVOKED'
  | 'CONTRADICTED'
  | 'SUSPENDED'
  | 'QUARANTINED';

export interface EvidenceItemV1 {
  schemaVersion: '1.0';
  evidenceId: string;
  domainId: IntelligenceDomainId;
  epistemicStatus: EpistemicStatus;
  qualityState: EvidenceQualityState;
  stance: 'SUPPORTING' | 'CONTRADICTING' | 'NEUTRAL';
  sourceIdentity: string;
  isSyntheticOrCurated: boolean;
  snapshotRef?: MarketSnapshotRef;
  publicationTimeIso: string | null;
  retrievalTimeIso: string | null;
  ageSec: number | null;
  slaSec: number;
  summary: string;
  metricValue?: number | string;
  metricUnit?: string;
  confidence: number; // Normalized 0..1
  transformation: string;
  methodologyVersion: string;
  inputDigest: string; // SHA-256
}

export interface ProvenanceRecordV1 {
  schemaVersion: '1.0';
  provenanceId: string;
  subjectType: 'DOSSIER' | 'DECISION' | 'ARBITRATION' | 'QUANT_CONSENSUS';
  subjectId: string;
  instrumentId: string;
  canonicalSymbol: string;
  snapshotRef?: MarketSnapshotRef;
  evidenceIds: string[];
  upstreamRecordIds: string[];
  modelVersions: Record<string, string>;
  inputsDigest: string;
  parametersDigest: string;
  reproducibilityHash: string;
  generatedAtIso: string;
}

export interface FundamentalObservationV1 {
  schemaVersion: '1.0';
  observationId: string;
  sourceId: string;
  upstreamOriginId: string;
  provider: string;
  sourceRecordId: string;
  instrumentId: string;
  canonicalSymbol: string;
  primaryRole: FundamentalRole;
  secondaryRoles: FundamentalRole[];
  epistemicStatus: EpistemicStatus;
  status: FundamentalLifecycleStatus;
  supersededBy?: string;
  isSingleAuthoritativeSource: boolean;
  isSyntheticOrCurated: boolean;
  originalValue: number | string;
  originalUnit: string;
  normalizedValue: number | string;
  normalizedUnit: string;
  currency?: string;
  occurredAtIso: string;
  publishedAtIso: string;
  retrievedAtIso: string;
  recordedAtIso: string;
  rawDigest: string;
}

export interface FundamentalEventRiskWindowV1 {
  schemaVersion: '1.0';
  eventId: string;
  eventPath: 'SCHEDULED' | 'UNSCHEDULED';
  category: string;
  title: string;
  importance: 'HIGH' | 'MEDIUM' | 'LOW';
  affectedInstrumentIds: string[];
  preEventStartIso: string;
  activeStartIso: string;
  activeEndIso: string;
  postEventEndIso: string;
  status: 'SCHEDULED' | 'ACTIVE' | 'RESOLVED' | 'REVISED' | 'CANCELED';
  clusterId?: string;
  sourceObservationIds: string[];
}

export interface FundamentalDossierSectionV1 {
  schemaVersion: '1.0';
  sectionId: string;
  instrumentId: string;
  snapshotRef: MarketSnapshotRef;
  completenessStatus:
    | 'COMPLETE'
    | 'PARTIALLY_COMPLETE'
    | 'INSUFFICIENT_EVIDENCE'
    | 'STALE_EVIDENCE'
    | 'CONFLICTING_EVIDENCE'
    | 'UNAVAILABLE';
  observationIds: string[];
  activeEventRiskIds: string[];
  syntheticOrCuratedCount: number;
  generatedAtIso: string;
}

export interface LlmExtractionProvenanceV1 {
  schemaVersion: '1.0';
  extractionId: string;
  promptVersion: string;
  model: string;
  inputEvidenceIds: string[];
  outputHash: string;
  epistemicStatus: 'INTERPRETATION' | 'UNVERIFIED_CLAIM';
  quarantined: boolean;
  quarantineReasons: string[];
  escalationAttemptBlocked: boolean;
  extractedAtIso: string;
}

// ---------------------------------------------------------------------------
// 3. Trade Intelligence Dossier Schema (v1.0)
// ---------------------------------------------------------------------------

export interface TradeIntelligenceDossierV1 extends TradeIntelligenceDossier {
  schemaVersion: '1.0';
  instrumentId: string;
  snapshotRef: MarketSnapshotRef;
  syntheticOrCuratedDomains: IntelligenceDomainId[];
  evidenceItemsV1: EvidenceItemV1[];
  provenanceV1: ProvenanceRecordV1;
  linkedDecisionIds: string[];
  fundamentalSection?: FundamentalDossierSectionV1;
}

// ---------------------------------------------------------------------------
// 4. Trade Decision Schema (v1.0) — Canonical BUY | SELL | WAIT | NO_TRADE
// ---------------------------------------------------------------------------

export type TradeDirection = 'BUY' | 'SELL' | 'WAIT' | 'NO_TRADE';

export type DecisionRiskStatus =
  | 'NOT_REQUIRED'
  | 'PENDING_REVIEW'
  | 'AUTHORIZED'
  | 'REJECTED'
  | 'EXPIRED';

export interface TradeEconomicsV1 {
  entryType: 'MARKET' | 'LIMIT' | 'NONE';
  entryPrice?: number;
  stopLossPrice?: number;
  takeProfitPrices: number[];
  intendedQuantity?: number;
  intendedNotionalUsd?: number;
  expectedGrossEdgeBps: number;
  estimatedFeeBps: number;
  estimatedSlippageBps: number;
  expectedNetReturnBps: number;
  rewardToRiskRatio?: number;
}

export interface TradeDecisionV1 {
  schemaVersion: '1.0';
  decisionId: string;
  correlationId: string;
  instrumentId: string;
  canonicalSymbol: string;
  direction: TradeDirection;
  selectedStrategyId: string;
  selectedStrategyVersion: string;
  arbitrationId?: string;
  detectedRegime: MarketRegime;
  horizon: TradingHorizon;
  dossierId?: string;
  provenanceId: string;
  snapshotRef: MarketSnapshotRef;
  supportingEvidence: EvidenceItemV1[];
  contradictingEvidence: EvidenceItemV1[];
  abstentionOrWaitReasons: string[];
  invalidationConditions: string[];
  economics: TradeEconomicsV1;
  confidencePct: number;
  uncertaintyPct: number;
  riskAuthorizationStatus: DecisionRiskStatus;
  riskAuthorizationId?: string;
  candidateId?: string;
  decidedAtIso: string;
  expiresAtIso?: string;
}

// ---------------------------------------------------------------------------
// 5. Risk Authorization Schema (v1.0)
// ---------------------------------------------------------------------------

export interface RiskAuthorizationConditionsV1 {
  maxOrderNotionalUsd: number;
  maxSlippageBps: number;
  allowedTradingMode: AtlasTradingMode;
  mustBeRiskReducingClose: boolean;
  requiresLiveConfirmation: boolean;
  expiresAtIso: string;
}

export interface RiskAuthorizationRecordV1 extends ShortLivedAuthorizationToken {
  schemaVersion: '1.0';
  decisionId: string;
  dossierId?: string;
  snapshotRef?: MarketSnapshotRef;
  policyVersion: string;
  isRiskReducingClose: boolean;
  limitsSnapshot: PaperRiskLimits;
  conditions: RiskAuthorizationConditionsV1;
}

export interface RiskRejectionRecordV1 extends RiskRejectionRecord {
  schemaVersion: '1.0';
  decisionId?: string;
  candidateId?: string;
  dossierId?: string;
  snapshotRef?: MarketSnapshotRef;
  quantity?: number;
  notionalUsd?: number;
  policyVersion: string;
  steps: AuthorizationCheckStepResult[];
}

// ---------------------------------------------------------------------------
// 6. OMS & Execution Event Contracts (v1.0)
// ---------------------------------------------------------------------------

export type OmsLifecycleEventType =
  | 'ORDER_ACCEPTED'
  | 'ORDER_REJECTED'
  | 'PARTIAL_FILL'
  | 'ORDER_FILLED'
  | 'ORDER_CANCELED'
  | 'CANCEL_REJECTED'
  | 'EXECUTION_TIMEOUT_UNCERTAIN'
  | 'POSITION_RECONCILED';

export interface OmsExecutionEventBaseV1 {
  schemaVersion: '1.0';
  executionEventId: string;
  eventType: OmsLifecycleEventType;
  correlationId: string;
  decisionId?: string;
  authorizationId?: string;
  orderId: string;
  clientOrderId: string;
  exchangeOrderId?: string;
  instrumentId: string;
  canonicalSymbol: string;
  venue: string;
  executionMode: ExecutionEnvironmentMode;
  tradingMode?: AtlasTradingMode;
  side: 'BUY' | 'SELL';
  orderedQty: number;
  filledQty: number;
  cumulativeQty: number;
  leavesQty: number;
  limitPrice?: number;
  fillPrice?: number;
  commissionAmount?: number;
  commissionAsset?: string;
  slippageBps?: number;
  reason?: string;
  reconciliationStatus?: 'MATCHED' | 'DRIFT_DETECTED' | 'ORDER_STATE_UNCERTAIN';
  occurredAtIso: string;
  legacyTimestamp?: string;
}

// ---------------------------------------------------------------------------
// Bridge Builders & End-to-End Decision Replay Verification
// ---------------------------------------------------------------------------

function parseBps(raw?: string): number {
  if (!raw) return 0;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? Number(n.toFixed(4)) : 0;
}

function parsePrice(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function domainEvidenceToV1(
  item: DomainEvidenceItem,
  snapshotRef: MarketSnapshotRef,
  stance: EvidenceItemV1['stance'] = 'NEUTRAL'
): EvidenceItemV1 {
  const inputDigest = canonicalPayloadDigest({
    domainId: item.domainId,
    sourceIdentity: item.sourceIdentity,
    summary: item.summary,
    publicationTimeIso: item.publicationTimeIso,
  });
  return {
    schemaVersion: '1.0',
    evidenceId: `EVID-${item.domainId}-${inputDigest.slice(2, 10).toUpperCase()}`,
    domainId: item.domainId,
    epistemicStatus: item.epistemicStatus,
    qualityState: item.qualityState,
    stance,
    sourceIdentity: item.sourceIdentity,
    isSyntheticOrCurated: Boolean(item.isSyntheticOrCurated),
    snapshotRef,
    publicationTimeIso: item.publicationTimeIso || null,
    retrievalTimeIso: item.retrievalTimeIso || null,
    ageSec: Number.isFinite(item.ageSec) ? item.ageSec : null,
    slaSec: item.slaSec,
    summary: item.summary,
    confidence:
      item.qualityState === 'VERIFIED'
        ? item.epistemicStatus === 'OBSERVED_FACT'
          ? 0.9
          : 0.72
        : item.qualityState === 'CONFLICTING'
        ? 0.35
        : 0.15,
    transformation: item.transformation,
    methodologyVersion: item.methodologyVersion,
    inputDigest,
  };
}

export function buildTradeDecisionV1(params: {
  instrumentId: string;
  canonicalSymbol: string;
  marketState: MarketStateSnapshot;
  candidate?: TradeCandidate | null;
  arbitration?: AdaptiveArbitrationDecision | null;
  dossier?: TradeIntelligenceDossier | null;
  horizon?: TradingHorizon;
  correlationId?: string;
  decidedAtIso?: string;
}): TradeDecisionV1 {
  const decidedAtIso = params.decidedAtIso ?? new Date().toISOString();
  const snapshotRef = buildMarketSnapshotRef({
    instrumentId: params.instrumentId,
    canonicalSymbol: params.canonicalSymbol,
    arateSequence: params.marketState.sequence,
    capturedAtIso: params.marketState.timestampIso,
  });

  const candidate = params.candidate ?? null;
  const arb = params.arbitration ?? null;
  const dossier = params.dossier ?? null;

  let direction: TradeDirection = 'WAIT';
  const abstentionReasons: string[] = [];

  if (!params.marketState.validAndFresh || params.marketState.noNewEntry) {
    direction = 'NO_TRADE';
    abstentionReasons.push(
      `ARATE quarantine active: ${params.marketState.quarantineReason ?? 'STALE_OR_NO_NEW_ENTRY'}`
    );
  } else if (dossier?.recommendation === 'ABSTAIN_NO_ACTION') {
    direction = 'NO_TRADE';
    abstentionReasons.push(...(dossier.abstentionReasons.length ? dossier.abstentionReasons : ['Doctrine abstention gate triggered']));
  } else if (arb?.actionRecommendation === 'ABSTAIN') {
    direction = 'WAIT';
    if (arb.abstainReason) abstentionReasons.push(arb.abstainReason);
  } else if (candidate) {
    direction = candidate.side;
  } else {
    direction = 'WAIT';
    abstentionReasons.push('No strategy candidate cleared regime and edge gates.');
  }

  const entryPrice = parsePrice(candidate?.entryPrice) ?? params.marketState.lastPrice;
  const stopLossPrice = parsePrice(candidate?.stopPrice);
  const takeProfitPrices = (candidate?.targetPrices ?? [])
    .map((p) => parsePrice(p))
    .filter((p): p is number => typeof p === 'number');

  const grossBps = candidate
    ? parseBps(candidate.expectedGrossEdge)
    : dossier
    ? Math.max(0, dossier.expectedNetEdgeBps + 4)
    : 0;
  const feeBps = candidate ? parseBps(candidate.estimatedFees) : 3.5;
  const slipBps = candidate ? parseBps(candidate.estimatedSlippage) : 1.5;
  const netBps = candidate
    ? parseBps(candidate.expectedNetEdge)
    : Number((grossBps - feeBps - slipBps).toFixed(4));

  const riskDist = stopLossPrice ? Math.abs(entryPrice - stopLossPrice) : 0;
  const rewardDist = takeProfitPrices[0] ? Math.abs(takeProfitPrices[0] - entryPrice) : 0;
  const rewardToRiskRatio =
    riskDist > 0 && rewardDist > 0 ? Number((rewardDist / riskDist).toFixed(2)) : undefined;

  const matrix = dossier?.evidenceMatrix ?? [];
  const supportingEvidence: EvidenceItemV1[] = matrix
    .filter((e) => e.qualityState === 'VERIFIED')
    .slice(0, 6)
    .map((e) => domainEvidenceToV1(e, snapshotRef, 'SUPPORTING'));

  const contradictingEvidence: EvidenceItemV1[] = matrix
    .filter(
      (e) =>
        e.qualityState === 'CONFLICTING' ||
        e.qualityState === 'STALE' ||
        e.qualityState === 'MISSING' ||
        e.qualityState === 'UNAVAILABLE'
    )
    .map((e) => domainEvidenceToV1(e, snapshotRef, 'CONTRADICTING'));

  if (dossier?.contradictions) {
    for (const ctr of dossier.contradictions) {
      contradictingEvidence.push({
        schemaVersion: '1.0',
        evidenceId: `EVID-${ctr.id}`,
        domainId: ctr.sourceDomain,
        epistemicStatus: 'INTERPRETATION',
        qualityState: 'CONFLICTING',
        stance: 'CONTRADICTING',
        sourceIdentity: 'Total Market Intelligence Contradiction Detector',
        isSyntheticOrCurated: false,
        snapshotRef,
        publicationTimeIso: decidedAtIso,
        retrievalTimeIso: decidedAtIso,
        ageSec: 0,
        slaSec: 60,
        summary: `${ctr.thesisClaim}: ${ctr.counterEvidence}`,
        confidence: ctr.severity === 'CRITICAL' ? 0.9 : 0.65,
        transformation: 'Cross-domain contradiction rule',
        methodologyVersion: 'doctrine-v1.0',
        inputDigest: canonicalPayloadDigest(ctr),
      });
    }
  }

  const confidencePct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        dossier?.confidencePct ??
          arb?.confidencePct ??
          params.marketState.regime.confidencePct ??
          50
      )
    )
  );
  const uncertaintyPct = Math.max(
    0,
    Math.min(
      100,
      100 - confidencePct + (contradictingEvidence.length > 0 ? Math.min(20, contradictingEvidence.length * 5) : 0)
    )
  );

  const selectedStrategyId = candidate?.strategyId ?? 'ATLAS_NO_TRADE_ORCHESTRATOR';
  const selectedStrategyVersion = candidate?.strategyVersion ?? '1.0.0';
  const decisionDigest = sha256Hex(
    `${params.instrumentId}|${direction}|${selectedStrategyId}|${params.marketState.sequence}|${decidedAtIso}`
  ).slice(0, 10);
  const decisionId = `DEC-${params.instrumentId.replace(/[^A-Z0-9]/gi, '')}-${decisionDigest.toUpperCase()}`;
  const correlationId = params.correlationId ?? `CORR-${decisionDigest.toUpperCase()}`;

  return {
    schemaVersion: '1.0',
    decisionId,
    correlationId,
    instrumentId: params.instrumentId,
    canonicalSymbol: params.canonicalSymbol,
    direction,
    selectedStrategyId,
    selectedStrategyVersion,
    arbitrationId: arb
      ? `ARB-${sha256Hex(`${arb.symbol}|${arb.winningStance}|${arb.evaluatedAtIso}`).slice(0, 8).toUpperCase()}`
      : undefined,
    detectedRegime: params.marketState.regime.current,
    horizon: params.horizon ?? dossier?.horizon ?? 'INTRADAY',
    dossierId: dossier?.dossierId,
    provenanceId: dossier?.provenance.recordId ?? `PRV-${decisionDigest.toUpperCase()}`,
    snapshotRef,
    supportingEvidence,
    contradictingEvidence,
    abstentionOrWaitReasons: abstentionReasons,
    invalidationConditions: candidate?.invalidationConditions ?? [
      'Regime shift or ARATE feed quarantine',
      ...(dossier?.explanations.professional.invalidationConditions ?? []),
    ],
    economics: {
      entryType: direction === 'WAIT' || direction === 'NO_TRADE' ? 'NONE' : candidate?.entryType ?? 'MARKET',
      entryPrice: direction === 'WAIT' || direction === 'NO_TRADE' ? undefined : entryPrice,
      stopLossPrice,
      takeProfitPrices,
      expectedGrossEdgeBps: grossBps,
      estimatedFeeBps: feeBps,
      estimatedSlippageBps: slipBps,
      expectedNetReturnBps: netBps,
      rewardToRiskRatio,
    },
    confidencePct,
    uncertaintyPct: Math.min(100, uncertaintyPct),
    riskAuthorizationStatus:
      direction === 'BUY' || direction === 'SELL' ? 'PENDING_REVIEW' : 'NOT_REQUIRED',
    candidateId: candidate?.candidateId,
    decidedAtIso,
    expiresAtIso: candidate?.expiresAt,
  };
}

export function buildOmsExecutionEventV1(params: {
  eventType: OmsLifecycleEventType;
  correlationId: string;
  decisionId?: string;
  authorizationId?: string;
  orderId: string;
  clientOrderId?: string;
  exchangeOrderId?: string;
  instrumentId: string;
  canonicalSymbol: string;
  venue: string;
  executionMode?: ExecutionEnvironmentMode;
  tradingMode?: AtlasTradingMode;
  side: 'BUY' | 'SELL';
  orderedQty: number;
  filledQty: number;
  cumulativeQty?: number;
  leavesQty?: number;
  limitPrice?: number;
  fillPrice?: number;
  commissionAmount?: number;
  commissionAsset?: string;
  slippageBps?: number;
  reason?: string;
  reconciliationStatus?: OmsExecutionEventBaseV1['reconciliationStatus'];
  occurredAtIso?: string;
  legacyTimestamp?: string;
}): OmsExecutionEventBaseV1 {
  const occurredAtIso = params.occurredAtIso ?? new Date().toISOString();
  const cumulativeQty = params.cumulativeQty ?? params.filledQty;
  const leavesQty = params.leavesQty ?? Math.max(0, Number((params.orderedQty - cumulativeQty).toFixed(8)));
  const digest = sha256Hex(
    `${params.eventType}|${params.orderId}|${cumulativeQty}|${occurredAtIso}`
  ).slice(0, 10);
  return {
    schemaVersion: '1.0',
    executionEventId: `EXE-${digest.toUpperCase()}`,
    eventType: params.eventType,
    correlationId: params.correlationId,
    decisionId: params.decisionId,
    authorizationId: params.authorizationId,
    orderId: params.orderId,
    clientOrderId: params.clientOrderId ?? params.orderId,
    exchangeOrderId: params.exchangeOrderId,
    instrumentId: params.instrumentId,
    canonicalSymbol: params.canonicalSymbol,
    venue: params.venue,
    executionMode: params.executionMode ?? 'SIMULATED_PAPER',
    tradingMode: params.tradingMode,
    side: params.side,
    orderedQty: params.orderedQty,
    filledQty: params.filledQty,
    cumulativeQty,
    leavesQty,
    limitPrice: params.limitPrice,
    fillPrice: params.fillPrice,
    commissionAmount: params.commissionAmount,
    commissionAsset: params.commissionAsset,
    slippageBps: params.slippageBps,
    reason: params.reason,
    reconciliationStatus: params.reconciliationStatus,
    occurredAtIso,
    legacyTimestamp: params.legacyTimestamp ?? new Date(occurredAtIso).toLocaleTimeString(),
  };
}

export interface DecisionReplayReport {
  decisionId: string;
  correlationId: string;
  valid: boolean;
  decision?: TradeDecisionV1;
  authorization?: ShortLivedAuthorizationToken;
  rejection?: RiskRejectionRecord;
  executionEvents: OmsExecutionEventBaseV1[];
  outboxRecords: OutboxEventRecord[];
  brokenLinks: string[];
}

/**
 * Verifies end-to-end reconstructability across Decision -> Risk Gate -> OMS Execution -> Outbox.
 */
export function replayDecisionCorrelationChain(params: {
  decisionId: string;
  decisions: TradeDecisionV1[];
  authorizations: ShortLivedAuthorizationToken[];
  rejections: RiskRejectionRecord[];
  executionEvents: OmsExecutionEventBaseV1[];
  outboxEvents: OutboxEventRecord[];
}): DecisionReplayReport {
  const decision = params.decisions.find((d) => d.decisionId === params.decisionId);
  if (!decision) {
    return {
      decisionId: params.decisionId,
      correlationId: '',
      valid: false,
      executionEvents: [],
      outboxRecords: [],
      brokenLinks: [`Missing TradeDecisionV1 ${params.decisionId}`],
    };
  }

  const brokenLinks: string[] = [];
  const authorization = params.authorizations.find(
    (a) =>
      a.authorizationId === decision.riskAuthorizationId ||
      a.decisionId === decision.decisionId ||
      (decision.candidateId && a.candidateId === decision.candidateId)
  );
  const rejection = params.rejections.find(
    (r) =>
      r.decisionId === decision.decisionId ||
      (decision.candidateId && r.candidateId === decision.candidateId)
  );
  const executionEvents = params.executionEvents.filter(
    (e) =>
      e.correlationId === decision.correlationId ||
      e.decisionId === decision.decisionId ||
      (authorization && e.authorizationId === authorization.authorizationId)
  );
  const outboxRecords = params.outboxEvents.filter(
    (o) =>
      o.correlationId === decision.correlationId ||
      o.aggregateId === decision.decisionId ||
      (authorization && o.aggregateId === authorization.authorizationId) ||
      executionEvents.some((ex) => ex.orderId === o.aggregateId)
  );

  if ((decision.direction === 'WAIT' || decision.direction === 'NO_TRADE') && executionEvents.length > 0) {
    brokenLinks.push(`Invariant violation: ${decision.direction} decision linked to execution events.`);
  }
  if (decision.riskAuthorizationStatus === 'AUTHORIZED' && !authorization) {
    brokenLinks.push(`Decision ${decision.decisionId} marked AUTHORIZED but no authorization record found.`);
  }
  if (executionEvents.some((ex) => !ex.authorizationId)) {
    brokenLinks.push(`Execution event for ${decision.decisionId} missing authorizationId.`);
  }

  return {
    decisionId: decision.decisionId,
    correlationId: decision.correlationId,
    valid: brokenLinks.length === 0,
    decision,
    authorization,
    rejection,
    executionEvents,
    outboxRecords,
    brokenLinks,
  };
}
