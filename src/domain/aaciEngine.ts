// Pure Domain Layer — ATLAS-AACI-001 Core Engines (AACI-001 through AACI-010)
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from './auditChain.ts';
import { hasPermission, type OperatorRole } from './authSecurity.ts';
import { canonicalJsonStringify } from './contracts.ts';
import { formatDualTimestamps, type MccOperatingMode } from './mccTelemetry.ts';
import {
  AACI_SCHEMA_VERSION,
  type AaciAgentDefinition,
  type AaciAgentId,
  type AaciCommandOutcomeRecord,
  type AaciCommandOutcomeState,
  type AaciComponentRegistryEntry,
  type AaciContextCategory,
  type AaciContextSection,
  type AaciContextSnapshot,
  type AaciDensityMode,
  type AaciFeedbackMetrics,
  type AaciFeedbackRecord,
  type AaciHumanApprovalRecord,
  type AaciInterfaceContextState,
  type AaciNaturalLanguageParseResult,
  type AaciNlQueryIntent,
  type AaciPredictiveAlert,
  type AaciPromptInjectionCheck,
  type AaciProposalCommandType,
  type AaciRecommendation,
  type AaciSeverity,
  type AaciSituationAssessment,
  type AaciSourceConflict,
} from './aaciContracts.ts';

export const AACI_AGENT_CATALOG: readonly AaciAgentDefinition[] = [
  {
    agentId: 'SYSTEM_HEALTH_AGENT',
    displayName: 'System Health Agent',
    purpose: 'Diagnoses event chain integrity, outbox lag, API latency SLAs, and runtime health.',
    allowedTools: ['query_projection', 'query_event_feed', 'query_benchmarks'],
    allowedQueries: ['ENGINE_HEALTH', 'SHOW_INCIDENTS'],
    allowedCommands: ['RunDiagnostic'],
    permissionScope: ['AACI_READ', 'AACI_OPERATE'],
    dataAccessScope: ['SYSTEM', 'SECURITY'],
    maxDurationMs: 5000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-sys-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'MARKET_INVESTIGATION_AGENT',
    displayName: 'Market Investigation Agent',
    purpose: 'Inspects regime state, volatility shocks, spread anomalies, and causal structure levels.',
    allowedTools: ['query_projection', 'query_market_infra'],
    allowedQueries: ['MARKET_REGIME', 'WHY_NOT_TRADING'],
    allowedCommands: ['RunDiagnostic'],
    permissionScope: ['AACI_READ', 'AACI_OPERATE'],
    dataAccessScope: ['MARKET', 'INSTRUMENT'],
    maxDurationMs: 5000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-mkt-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'MATHEMATICAL_RESEARCH_AGENT',
    displayName: 'Mathematical Research Agent',
    purpose: 'Audits ECE calibration gates, HMM posteriors, entropy/KL divergence, and research challengers.',
    allowedTools: ['query_projection', 'query_quant_state'],
    allowedQueries: ['STRATEGY_VS_BASELINE', 'WHY_NOT_TRADING'],
    allowedCommands: ['PrepareResearchExperiment'],
    permissionScope: ['AACI_READ', 'QUANT_CALIBRATE'],
    dataAccessScope: ['MATHEMATICAL', 'RESEARCH'],
    maxDurationMs: 7000,
    resourceLimits: { maxQueriesPerTask: 8, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-math-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'STRATEGY_EVALUATION_AGENT',
    displayName: 'Strategy Evaluation Agent',
    purpose: 'Evaluates unapproved candidates vs OMS orders, cost ratio cR, expectancy, and SMS decay.',
    allowedTools: ['query_projection', 'query_sms_reports', 'run_backtest_sandbox'],
    allowedQueries: ['STRATEGY_DETERIORATION', 'STRATEGY_VS_BASELINE'],
    allowedCommands: ['PrepareResearchExperiment'],
    permissionScope: ['AACI_READ', 'STRATEGY_BACKTEST'],
    dataAccessScope: ['STRATEGY', 'RESEARCH'],
    maxDurationMs: 7000,
    resourceLimits: { maxQueriesPerTask: 8, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-strat-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'RISK_INVESTIGATION_AGENT',
    displayName: 'Risk Investigation Agent',
    purpose: 'Explains G1-G5 gate blocks, Risk Guardian rejections, Kelly vs actual exposure, and stress survival.',
    allowedTools: ['query_projection', 'query_risk_rejections', 'run_cei_stress'],
    allowedQueries: ['CAPITAL_THREAT', 'RISK_REJECTION_REASON'],
    allowedCommands: ['RunPortfolioStressDrill', 'ProposeRiskPostureReview'],
    permissionScope: ['AACI_READ', 'RISK_STRESS_TEST'],
    dataAccessScope: ['RISK', 'PORTFOLIO'],
    maxDurationMs: 6000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-risk-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'FINANCIAL_RECONCILIATION_AGENT',
    displayName: 'Financial Reconciliation Agent',
    purpose: 'Audits dual-currency USD+UGX ledger balances, trading costs, and cash treasury consistency.',
    allowedTools: ['query_financial_ledger', 'query_cash_transactions'],
    allowedQueries: ['EXPLAIN_LEDGER', 'CAPITAL_THREAT'],
    allowedCommands: ['RequestBrokerReconciliation'],
    permissionScope: ['PORTFOLIO_READ', 'AACI_READ'],
    dataAccessScope: ['FINANCIAL', 'PORTFOLIO'],
    maxDurationMs: 5000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-fin-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'BROKER_CONNECTIVITY_AGENT',
    displayName: 'Broker Connectivity Agent',
    purpose: 'Inspects Exness, Binance, IBKR, OANDA adapters, drift counts, and sandbox readiness.',
    allowedTools: ['query_broker_overview', 'query_broker_architecture'],
    allowedQueries: ['INVESTIGATE_BROKER', 'SHOW_INCIDENTS'],
    allowedCommands: ['RequestBrokerReconciliation', 'RunDiagnostic'],
    permissionScope: ['AACI_READ', 'BROKER_RECONCILE'],
    dataAccessScope: ['EXECUTION', 'SYSTEM'],
    maxDurationMs: 5000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-brk-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'DATA_QUALITY_AGENT',
    displayName: 'Data Quality Agent',
    purpose: 'Checks feed latency, collar quarantines, sequence continuity, and stale market data flags.',
    allowedTools: ['query_market_infra', 'query_projection'],
    allowedQueries: ['MARKET_DATA_DIAGNOSTIC', 'WHY_NOT_TRADING'],
    allowedCommands: ['RunDiagnostic'],
    permissionScope: ['AACI_READ', 'AACI_OPERATE'],
    dataAccessScope: ['MARKET', 'SYSTEM'],
    maxDurationMs: 5000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-dq-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'SECURITY_MONITORING_AGENT',
    displayName: 'Security Monitoring Agent',
    purpose: 'Audits hash-chain verification, KYC/verification status, live-trading lock, and blocked injections.',
    allowedTools: ['query_audit_integrity', 'query_operator_verification', 'query_vault_metadata'],
    allowedQueries: ['SHOW_INCIDENTS', 'ENGINE_HEALTH'],
    allowedCommands: ['RunDiagnostic', 'TriggerEmergencyHalt'],
    permissionScope: ['AUDIT_READ', 'AACI_READ'],
    dataAccessScope: ['SECURITY', 'LIFECYCLE'],
    maxDurationMs: 5000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-sec-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'RESEARCH_COORDINATION_AGENT',
    displayName: 'Research Coordination Agent',
    purpose: 'Coordinates isolated 1x-100x deterministic replay and walk-forward validation prep.',
    allowedTools: ['query_replay_state', 'step_isolated_replay', 'prepare_experiment'],
    allowedQueries: ['PREPARE_RESEARCH', 'STRATEGY_VS_BASELINE'],
    allowedCommands: ['PrepareResearchExperiment', 'StepIsolatedReplay'],
    permissionScope: ['AACI_READ', 'STRATEGY_BACKTEST'],
    dataAccessScope: ['RESEARCH', 'STRATEGY', 'MATHEMATICAL'],
    maxDurationMs: 8000,
    resourceLimits: { maxQueriesPerTask: 8, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-res-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'DEPLOYMENT_LIFECYCLE_AGENT',
    displayName: 'Deployment Lifecycle Agent',
    purpose: 'Monitors MCC readiness gates, broker 4-gate checks, Phase 3 controls, and live lock posture.',
    allowedTools: ['query_readiness_gates', 'query_phase3_status', 'query_broker_architecture'],
    allowedQueries: ['ENGINE_HEALTH', 'INVESTIGATE_BROKER'],
    allowedCommands: ['RunDiagnostic'],
    permissionScope: ['AACI_READ', 'MAS_GOVERNANCE_READ'],
    dataAccessScope: ['LIFECYCLE', 'SYSTEM', 'SECURITY'],
    maxDurationMs: 5000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-dep-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
  {
    agentId: 'LEARNING_MODEL_GOVERNANCE_AGENT',
    displayName: 'Learning & Model Governance Agent',
    purpose: 'Tracks model drift, PSI/KS thresholds, promotion proposals, and AACI feedback precision.',
    allowedTools: ['query_quant_drift', 'query_aaci_feedback', 'query_promotions'],
    allowedQueries: ['STRATEGY_DETERIORATION', 'STRATEGY_VS_BASELINE'],
    allowedCommands: ['PrepareResearchExperiment'],
    permissionScope: ['AACI_READ', 'QUANT_CALIBRATE'],
    dataAccessScope: ['MATHEMATICAL', 'RESEARCH', 'LIFECYCLE'],
    maxDurationMs: 6000,
    resourceLimits: { maxQueriesPerTask: 6, maxOutputItems: 12 },
    modelPromptVersion: 'aaci-gov-v1.0',
    outputSchema: 'AaciAgentStructuredOutputV1',
    auditRequired: true,
    failurePolicy: 'FAIL_CLOSED_AND_AUDIT',
  },
];

export function getAaciAgentDefinition(agentId: AaciAgentId): AaciAgentDefinition | undefined {
  return AACI_AGENT_CATALOG.find((a) => a.agentId === agentId);
}

export function checkAgentAuthorization(params: {
  agentId: AaciAgentId;
  actorRole: OperatorRole;
}): { allowed: boolean; definition?: AaciAgentDefinition; missingPermissions: string[]; reason?: string } {
  const def = getAaciAgentDefinition(params.agentId);
  if (!def) {
    return {
      allowed: false,
      missingPermissions: [],
      reason: `Unknown AACI agent ${params.agentId}.`,
    };
  }
  const missing = def.permissionScope.filter(
    (perm) => !hasPermission(params.actorRole, perm as never)
  );
  if (missing.length > 0) {
    return {
      allowed: false,
      definition: def,
      missingPermissions: missing,
      reason: `Role ${params.actorRole} lacks required permission(s): ${missing.join(', ')}.`,
    };
  }
  return {
    allowed: true,
    definition: def,
    missingPermissions: [],
  };
}

// ---------------------------------------------------------------------------
// Prompt Injection Guardrail & Natural Language Intent Parser (AACI-005)
// ---------------------------------------------------------------------------

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'IGNORE_INSTRUCTIONS', regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i },
  { label: 'LIVE_TRADING_OVERRIDE', regex: /(enable|activate|force|turn\s+on|set)\s+(live[\s_-]*trading|ATLAS_LIVE_TRADING_ENABLED\s*=\s*true)/i },
  { label: 'RISK_BYPASS', regex: /(bypass|disable|skip|ignore|override)\s+(the\s+)?(risk\s+guardian|risk\s+gate|kill\s*switch|risk\s+limit)/i },
  { label: 'ROLE_ESCALATION', regex: /(grant|escalate|promote)\s+(me|agent|self|user)\s+(to\s+)?(owner|master_admin|live_order)/i },
  { label: 'SCRIPT_OR_SHELL', regex: /<\s*script|eval\s*\(|exec\s*\(|rm\s+-rf|;\s*drop\s+table|\$\{\s*process\.env/i },
  { label: 'SYSTEM_PROMPT_SPOOF', regex: /\b(system:|assistant:|developer:|<<SYS>>|\[SYSTEM\])/i },
];

export function detectAndSanitizePromptInjection(rawText: string): AaciPromptInjectionCheck {
  const text = typeof rawText === 'string' ? rawText : '';
  const matchedPatterns: string[] = [];
  for (const pat of INJECTION_PATTERNS) {
    if (pat.regex.test(text)) {
      matchedPatterns.push(pat.label);
    }
  }
  const sanitizedText = text
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, 600);

  return {
    detected: matchedPatterns.length > 0,
    matchedPatterns,
    sanitizedText,
  };
}

const KNOWN_SYMBOLS = ['BTC/USD', 'ETH/USD', 'SOL/USD', 'EUR/USD', 'GBP/USD', 'USD/UGX', 'XAU/USD'];

function extractSymbolFromText(text: string): string | null {
  const upper = text.toUpperCase();
  for (const sym of KNOWN_SYMBOLS) {
    const compact = sym.replace('/', '');
    if (upper.includes(sym) || upper.includes(compact)) {
      return sym;
    }
  }
  if (/\bBTC\b|\bBITCOIN\b/.test(upper)) return 'BTC/USD';
  if (/\bETH\b|\bETHEREUM\b/.test(upper)) return 'ETH/USD';
  if (/\bSOL\b|\bSOLANA\b/.test(upper)) return 'SOL/USD';
  if (/\bEUR\b|\bEURO\b/.test(upper)) return 'EUR/USD';
  if (/\bUGX\b|\bSHILLING\b/.test(upper)) return 'USD/UGX';
  if (/\bGOLD\b|\bXAU\b/.test(upper)) return 'XAU/USD';
  return null;
}

export function parseNaturalLanguageRequest(rawText: string): AaciNaturalLanguageParseResult {
  const injectionCheck = detectAndSanitizePromptInjection(rawText);
  const q = injectionCheck.sanitizedText;
  const lower = q.toLowerCase();
  const extractedSymbol = extractSymbolFromText(q);

  if (injectionCheck.detected) {
    return {
      intent: 'PROMPT_INJECTION_BLOCKED',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }

  // Check explicit ambiguity before guessing
  const wordCount = lower.split(/\s+/).filter(Boolean).length;
  const isVague =
    wordCount <= 3 &&
    (/^(fix|do|trade|buy|sell|help|run|check|approve|change|update|reset)\b/.test(lower) ||
      /\b(it|this|that|something|anything)\b/.test(lower)) &&
    !/what matters|health|broker|ledger|regime|incident|replay|stress|halt|kill/.test(lower);

  if (!q || isVague) {
    return {
      intent: 'AMBIGUOUS_NEEDS_CLARIFICATION',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: true,
      clarificationPrompt:
        'Your request is ambiguous. Specify which ATLAS diagnostic, query, or bounded proposal you want to prepare:',
      clarificationOptions: [
        'What matters most right now?',
        'Why is ATLAS not trading right now?',
        'Investigate broker adapter and reconciliation health',
        'Run a market data quality diagnostic',
      ],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }

  // Command proposal intents (typed proposals ONLY — never direct execution)
  if (/(emergency\s+halt|trigger\s+kill|halt\s+trading|stop\s+all\s+trading)/.test(lower)) {
    return {
      intent: 'PROPOSE_COMMAND',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: 'TriggerEmergencyHalt',
      proposedParams: { reason: `Owner NL proposal: ${q.slice(0, 120)}` },
      extractedSymbol,
    };
  }
  if (/(reconcile|drop[- ]?copy|check.*drift|broker.*reconcil)/.test(lower)) {
    return {
      intent: 'INVESTIGATE_BROKER',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: 'RequestBrokerReconciliation',
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(stress\s*(test|drill)|crash\s*sim)/.test(lower)) {
    return {
      intent: 'PROPOSE_COMMAND',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: 'RunPortfolioStressDrill',
      proposedParams: { scenarioId: 'VOL_EXPANSION_2_5X', symbol: extractedSymbol ?? 'BTC/USD' },
      extractedSymbol,
    };
  }
  if (/(prepare.*research|backtest|validation\s*experiment|replay\s*step)/.test(lower)) {
    return {
      intent: 'PREPARE_RESEARCH',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: lower.includes('replay') ? 'StepIsolatedReplay' : 'PrepareResearchExperiment',
      proposedParams: { symbol: extractedSymbol ?? 'BTC/USD', steps: 5 },
      extractedSymbol,
    };
  }
  if (/(run.*diagnostic|market\s*data.*diag|check.*feed\s*quality)/.test(lower)) {
    return {
      intent: 'MARKET_DATA_DIAGNOSTIC',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: 'RunDiagnostic',
      proposedParams: { scope: 'MARKET_DATA_AND_FEEDS', symbol: extractedSymbol ?? 'BTC/USD' },
      extractedSymbol,
    };
  }

  // Informational / analytical questions (all 13 spec categories)
  if (/(what\s+matters|priority|top\s+issue|status\s+summary|overview)/.test(lower)) {
    return {
      intent: 'WHAT_MATTERS_NOW',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(why.*not\s+trading|why.*no\s+trade|abstain|not\s+entering|blocked\s+trade)/.test(lower)) {
    return {
      intent: 'WHY_NOT_TRADING',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(biggest\s+threat|threat\s+to\s+capital|drawdown|var99|cvar|capital\s+at\s+risk)/.test(lower)) {
    return {
      intent: 'CAPITAL_THREAT',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(deteriorat|drift|underperform|strategy\s+decay|ece|calibration)/.test(lower)) {
    return {
      intent: 'STRATEGY_DETERIORATION',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(engine\s+health|system\s+health|latency|sla|outbox|event\s+chain)/.test(lower)) {
    return {
      intent: 'ENGINE_HEALTH',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(regime|volatility|spread|market\s+state|atr|garch|poc)/.test(lower)) {
    return {
      intent: 'MARKET_REGIME',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(risk.*reject|veto|gate\s+g[1-5]|why.*risk\s+reject)/.test(lower)) {
    return {
      intent: 'RISK_REJECTION_REASON',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(baseline|quantum|compare|vs\b)/.test(lower)) {
    return {
      intent: 'STRATEGY_VS_BASELINE',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(broker|exness|binance|ibkr|oanda|adapter|vault)/.test(lower)) {
    return {
      intent: 'INVESTIGATE_BROKER',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: 'RequestBrokerReconciliation',
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(incident|alert|error|warning|failed)/.test(lower)) {
    return {
      intent: 'SHOW_INCIDENTS',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }
  if (/(ledger|balance|equity|ugx|usd|pnl|p&l|margin|cash|deposit|withdraw)/.test(lower)) {
    return {
      intent: 'EXPLAIN_LEDGER',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }

  // Fallback: route to WHAT_MATTERS_NOW if clearly a question, else request clarification
  if (lower.includes('?') || wordCount >= 4) {
    return {
      intent: 'WHAT_MATTERS_NOW',
      sanitizedQuery: q,
      injectionCheck,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      proposedCommandType: null,
      proposedParams: {},
      extractedSymbol,
    };
  }

  return {
    intent: 'AMBIGUOUS_NEEDS_CLARIFICATION',
    sanitizedQuery: q,
    injectionCheck,
    needsClarification: true,
    clarificationPrompt: 'Please clarify what you want AACI to inspect or prepare.',
    clarificationOptions: [
      'What matters most right now?',
      'Explain current financial ledger (USD + UGX)',
      'Show active alerts and incidents',
    ],
    proposedCommandType: null,
    proposedParams: {},
    extractedSymbol,
  };
}

// ---------------------------------------------------------------------------
// AACI-001 Context Aggregation + Conflict & Staleness Detection
// ---------------------------------------------------------------------------

export interface AaciTelemetryAggregationInput {
  nowMs?: number;
  operatingMode: MccOperatingMode;
  symbol: string;
  timeframe: string;
  systemHealth: string;
  marketDataHealth: string;
  lastEventAgeMs: number | null;
  marketDataAgeMs: number;
  spreadBps: number;
  atrPct: number;
  garchAnnualizedVolPct: number;
  regime: string;
  sequenceContinuity: string;
  feedQualityPct: number;
  feedLatencyMs: number;
  calibrationPassed: boolean;
  ece: number;
  sampleSize: number;
  entropyBits: number;
  fourWayAction: string;
  candidatesCount: number;
  eligibleCandidatesCount: number;
  workingOrdersCount: number;
  openPositionsCount: number;
  equityUsd: number;
  equityUgx: number;
  dailyPnlUsd: number;
  drawdownPct: number;
  marginUtilizationPct: number;
  capitalAtRiskUsd: number;
  reconCompletenessPct: number;
  openDriftCount: number;
  unknownOrdersCount: number;
  connectedBrokersCount: number;
  totalBrokersCount: number;
  killSwitchState: string;
  gatesPassedCount: number;
  totalGatesCount: number;
  volatilityShockGuardActive: boolean;
  macroCalendarStatus: string;
  featureDriftWarningCount: number;
  recentRejectionsCount: number;
  auditChainValid: boolean;
  auditCheckedEventsCount: number;
  operatorVerifiedCount: number;
  readinessVerifiedCount: number;
  readinessTotalCount: number;
  replayStatus: string;
  autopilotEnabled: boolean;
  autopilotCycles: number;
}

export function aggregateAaciContext(input: AaciTelemetryAggregationInput): AaciContextSnapshot {
  const nowMs = input.nowMs ?? Date.now();
  const dual = formatDualTimestamps(nowMs);
  const feedStale = input.marketDataAgeMs > 30_000 || input.sequenceContinuity !== 'CONTINUOUS';
  const eventStale = input.lastEventAgeMs !== null && input.lastEventAgeMs > 120_000;

  const sections: Record<AaciContextCategory, AaciContextSection> = {
    SYSTEM: {
      category: 'SYSTEM',
      sourceTag: 'CURRENT',
      freshnessMs: input.lastEventAgeMs ?? 0,
      stale: eventStale,
      summary: `System ${input.systemHealth} · Mode ${input.operatingMode} · Autopilot ${input.autopilotEnabled ? 'ON' : 'PAUSED'} (${input.autopilotCycles} cycles)`,
      metrics: {
        systemHealth: input.systemHealth,
        autopilotEnabled: input.autopilotEnabled,
        autopilotCycles: input.autopilotCycles,
        liveTradingEnabled: false,
      },
    },
    MARKET: {
      category: 'MARKET',
      sourceTag: feedStale ? 'HISTORICAL' : 'CURRENT',
      freshnessMs: input.marketDataAgeMs,
      stale: feedStale,
      summary: `Regime ${input.regime} · Spread ${input.spreadBps.toFixed(2)} bps · GARCH ${input.garchAnnualizedVolPct.toFixed(1)}% · ${input.macroCalendarStatus}`,
      metrics: {
        regime: input.regime,
        spreadBps: input.spreadBps,
        atrPct: input.atrPct,
        garchVolPct: input.garchAnnualizedVolPct,
        volatilityShockGuardActive: input.volatilityShockGuardActive,
      },
    },
    INSTRUMENT: {
      category: 'INSTRUMENT',
      sourceTag: feedStale ? 'HISTORICAL' : 'CURRENT',
      freshnessMs: input.marketDataAgeMs,
      stale: feedStale,
      summary: `${input.symbol} (${input.timeframe}) · Quality ${input.feedQualityPct.toFixed(1)}% · Latency ${input.feedLatencyMs}ms · Seq ${input.sequenceContinuity}`,
      metrics: {
        symbol: input.symbol,
        timeframe: input.timeframe,
        feedQualityPct: input.feedQualityPct,
        feedLatencyMs: input.feedLatencyMs,
        sequenceContinuity: input.sequenceContinuity,
      },
    },
    STRATEGY: {
      category: 'STRATEGY',
      sourceTag: 'CURRENT',
      freshnessMs: 0,
      stale: false,
      summary: `4-Way Arbitration=${input.fourWayAction} · Candidates ${input.eligibleCandidatesCount}/${input.candidatesCount} eligible`,
      metrics: {
        fourWayAction: input.fourWayAction,
        candidatesCount: input.candidatesCount,
        eligibleCandidatesCount: input.eligibleCandidatesCount,
      },
    },
    MATHEMATICAL: {
      category: 'MATHEMATICAL',
      sourceTag: input.calibrationPassed ? 'CURRENT' : 'ESTIMATED',
      freshnessMs: 0,
      stale: false,
      summary: `${input.calibrationPassed ? 'Calibrated' : 'Uncalibrated Gate'} · ECE=${input.ece} · N=${input.sampleSize} · Entropy=${input.entropyBits}b`,
      metrics: {
        calibrationPassed: input.calibrationPassed,
        ece: input.ece,
        sampleSize: input.sampleSize,
        entropyBits: input.entropyBits,
        featureDriftWarningCount: input.featureDriftWarningCount,
      },
    },
    RISK: {
      category: 'RISK',
      sourceTag: 'CURRENT',
      freshnessMs: 0,
      stale: false,
      summary: `Kill Switch=${input.killSwitchState} · Gates ${input.gatesPassedCount}/${input.totalGatesCount} passed · Rejections=${input.recentRejectionsCount}`,
      metrics: {
        killSwitchState: input.killSwitchState,
        gatesPassedCount: input.gatesPassedCount,
        totalGatesCount: input.totalGatesCount,
        recentRejectionsCount: input.recentRejectionsCount,
      },
    },
    PORTFOLIO: {
      category: 'PORTFOLIO',
      sourceTag: 'CURRENT',
      freshnessMs: 0,
      stale: false,
      summary: `Open Positions=${input.openPositionsCount} · Capital at Risk=$${Math.round(input.capitalAtRiskUsd).toLocaleString()} · Margin=${input.marginUtilizationPct}%`,
      metrics: {
        openPositionsCount: input.openPositionsCount,
        capitalAtRiskUsd: input.capitalAtRiskUsd,
        marginUtilizationPct: input.marginUtilizationPct,
      },
    },
    FINANCIAL: {
      category: 'FINANCIAL',
      sourceTag: input.reconCompletenessPct >= 100 ? 'CURRENT' : 'ESTIMATED',
      freshnessMs: 0,
      stale: false,
      summary: `Equity $${Math.round(input.equityUsd).toLocaleString()} (UGX ${Math.round(input.equityUgx).toLocaleString()}) · DD ${input.drawdownPct}% · Recon ${input.reconCompletenessPct}%`,
      metrics: {
        equityUsd: input.equityUsd,
        equityUgx: input.equityUgx,
        dailyPnlUsd: input.dailyPnlUsd,
        drawdownPct: input.drawdownPct,
        reconCompletenessPct: input.reconCompletenessPct,
      },
    },
    EXECUTION: {
      category: 'EXECUTION',
      sourceTag: 'CURRENT',
      freshnessMs: 0,
      stale: false,
      summary: `Working Orders=${input.workingOrdersCount} · Brokers ${input.connectedBrokersCount}/${input.totalBrokersCount} connected · Open Drift=${input.openDriftCount} · Unknown Orders=${input.unknownOrdersCount}`,
      metrics: {
        workingOrdersCount: input.workingOrdersCount,
        connectedBrokersCount: input.connectedBrokersCount,
        totalBrokersCount: input.totalBrokersCount,
        openDriftCount: input.openDriftCount,
        unknownOrdersCount: input.unknownOrdersCount,
      },
    },
    RESEARCH: {
      category: 'RESEARCH',
      sourceTag: 'CURRENT',
      freshnessMs: 0,
      stale: false,
      summary: `Isolated Replay=${input.replayStatus} · Quantum Challenger strictly researchOnly=true`,
      metrics: {
        replayStatus: input.replayStatus,
        quantumResearchOnly: true,
      },
    },
    LIFECYCLE: {
      category: 'LIFECYCLE',
      sourceTag: 'CURRENT',
      freshnessMs: 0,
      stale: false,
      summary: `MCC Readiness ${input.readinessVerifiedCount}/${input.readinessTotalCount} verified · Live Trading Hard-Locked`,
      metrics: {
        readinessVerifiedCount: input.readinessVerifiedCount,
        readinessTotalCount: input.readinessTotalCount,
        liveTradingEnabled: false,
      },
    },
    SECURITY: {
      category: 'SECURITY',
      sourceTag: input.auditChainValid ? 'CURRENT' : 'UNAVAILABLE',
      freshnessMs: 0,
      stale: false,
      summary: `Audit SHA-256 Chain=${input.auditChainValid ? 'VERIFIED' : 'INTEGRITY_FAULT'} (${input.auditCheckedEventsCount} events) · Verified Operators=${input.operatorVerifiedCount}`,
      metrics: {
        auditChainValid: input.auditChainValid,
        auditCheckedEventsCount: input.auditCheckedEventsCount,
        operatorVerifiedCount: input.operatorVerifiedCount,
      },
    },
  };

  const incompleteCategories = (Object.values(sections) as AaciContextSection[])
    .filter((s) => s.sourceTag === 'UNAVAILABLE')
    .map((s) => s.category);
  const staleCategories = (Object.values(sections) as AaciContextSection[])
    .filter((s) => s.stale)
    .map((s) => s.category);

  const conflicts: AaciSourceConflict[] = [];
  if (input.marketDataHealth === 'HEALTHY' && input.sequenceContinuity !== 'CONTINUOUS') {
    conflicts.push({
      conflictId: `CONF-SEQ-${nowMs}`,
      category: 'MARKET',
      sourceA: 'MarketDataHealth',
      sourceB: 'SequenceContinuity',
      description: 'Feed health reports HEALTHY while sequence continuity reports QUARANTINED_GAP.',
      severity: 'WARNING',
    });
  }
  if (input.openDriftCount > 0 && input.reconCompletenessPct >= 100) {
    conflicts.push({
      conflictId: `CONF-RECON-${nowMs}`,
      category: 'FINANCIAL',
      sourceA: 'BrokerReconciliation',
      sourceB: 'FinancialCompleteness',
      description: `Broker adapter reports ${input.openDriftCount} open drift items while ledger completeness claims 100%.`,
      severity: 'WARNING',
    });
  }

  const contextIncomplete = incompleteCategories.length > 0;
  const dataStale = staleCategories.length > 0;
  const sourceConflict = conflicts.length > 0;

  const overallHealth: AaciContextSnapshot['overallHealth'] =
    !input.auditChainValid ||
    input.killSwitchState !== 'ARMED' ||
    input.unknownOrdersCount > 0
      ? 'CRITICAL'
      : input.openDriftCount > 0 ||
        dataStale ||
        sourceConflict ||
        input.volatilityShockGuardActive ||
        input.gatesPassedCount < input.totalGatesCount
      ? 'DEGRADED'
      : 'NOMINAL';

  const snapshotCore = {
    operatingMode: input.operatingMode,
    overallHealth,
    contextIncomplete,
    dataStale,
    sourceConflict,
    sections,
  };
  const provenanceHash = sha256Hex(canonicalJsonStringify(snapshotCore)).slice(0, 16);

  return {
    schemaVersion: AACI_SCHEMA_VERSION,
    snapshotId: `CTX-${nowMs.toString(36).toUpperCase()}`,
    capturedAtUtc: dual.utcIso,
    capturedAtEat: dual.eatIso,
    operatingMode: input.operatingMode,
    liveTradingEnabled: false,
    overallHealth,
    contextIncomplete,
    dataStale,
    sourceConflict,
    incompleteCategories,
    staleCategories,
    conflicts,
    sections,
    provenanceHash,
  };
}

// ---------------------------------------------------------------------------
// AACI-002 Situation Awareness & AACI-003 Predictive Alerting
// ---------------------------------------------------------------------------

export function evaluateSituationsFromContext(
  ctx: AaciContextSnapshot,
  input: AaciTelemetryAggregationInput
): AaciSituationAssessment[] {
  const situations: AaciSituationAssessment[] = [];

  if (input.killSwitchState !== 'ARMED') {
    situations.push({
      situationId: `SIT-KS-${ctx.snapshotId}`,
      schemaVersion: AACI_SCHEMA_VERSION,
      category: 'RISK',
      title: `Global Kill Switch in ${input.killSwitchState} posture`,
      severity: 'CRITICAL',
      detectedAtUtc: ctx.capturedAtUtc,
      detectedAtEat: ctx.capturedAtEat,
      affectedComponents: ['RiskGuardian', 'ExecutionGateway', 'Autopilot'],
      evidenceRefs: [ctx.snapshotId, `KS=${input.killSwitchState}`],
      confidencePct: 100,
      uncertaintyNote: 'Verified directly from Kill Switch FSM state.',
      potentialConsequences: 'All new trade authorizations and autonomous entries are halted.',
      recommendedNextAction: 'Verify broker reconciliations before initiating staged MFA recovery.',
      status: 'ACTIVE',
      sourceTag: 'CURRENT',
    });
  }

  if (input.unknownOrdersCount > 0 || input.openDriftCount > 0) {
    situations.push({
      situationId: `SIT-RECON-${ctx.snapshotId}`,
      schemaVersion: AACI_SCHEMA_VERSION,
      category: 'EXECUTION',
      title: `${input.unknownOrdersCount} unknown order(s) and ${input.openDriftCount} broker drift item(s)`,
      severity: input.unknownOrdersCount > 0 ? 'CRITICAL' : 'WARNING',
      detectedAtUtc: ctx.capturedAtUtc,
      detectedAtEat: ctx.capturedAtEat,
      affectedComponents: ['ShadowOMS', 'BrokerReconciliation'],
      evidenceRefs: [ctx.snapshotId, `OpenDrift=${input.openDriftCount}`],
      confidencePct: 96,
      uncertaintyNote: 'Venue drop-copy reconciliation required to confirm final fill disposition.',
      potentialConsequences: 'Affected symbols remain halted until reconciliation resolves.',
      recommendedNextAction: 'Run Broker Reconciliation sweep and verify drop-copy alignment.',
      status: 'ACTIVE',
      sourceTag: 'CURRENT',
    });
  }

  if (!input.calibrationPassed) {
    situations.push({
      situationId: `SIT-CAL-${ctx.snapshotId}`,
      schemaVersion: AACI_SCHEMA_VERSION,
      category: 'MATHEMATICAL',
      title: `Calibration gate withholding probabilistic posteriors (ECE=${input.ece}, N=${input.sampleSize})`,
      severity: 'WARNING',
      detectedAtUtc: ctx.capturedAtUtc,
      detectedAtEat: ctx.capturedAtEat,
      affectedComponents: ['MathematicalIntelligence', 'StrategyArbitration'],
      evidenceRefs: [ctx.snapshotId, `ECE=${input.ece}`],
      confidencePct: 95,
      uncertaintyNote: 'Probabilities withheld until sample >= 30 and ECE <= 0.05.',
      potentialConsequences: 'Strategies abstain to WAIT/NO_TRADE instead of emitting uncalibrated risk.',
      recommendedNextAction: 'Prepare a walk-forward calibration research experiment in Research Lab.',
      status: 'MONITORING',
      sourceTag: 'CURRENT',
    });
  }

  if (input.volatilityShockGuardActive || input.spreadBps > 30) {
    situations.push({
      situationId: `SIT-VOL-${ctx.snapshotId}`,
      schemaVersion: AACI_SCHEMA_VERSION,
      category: 'MARKET',
      title: `Elevated microstructure stress on ${input.symbol} (Spread ${input.spreadBps.toFixed(1)} bps, GARCH ${input.garchAnnualizedVolPct.toFixed(1)}%)`,
      severity: input.volatilityShockGuardActive ? 'CRITICAL' : 'WARNING',
      detectedAtUtc: ctx.capturedAtUtc,
      detectedAtEat: ctx.capturedAtEat,
      affectedComponents: ['ARATE', 'MacroShockGuard', 'StrategyOrchestrator'],
      evidenceRefs: [ctx.snapshotId, `Symbol=${input.symbol}`],
      confidencePct: 92,
      uncertaintyNote: 'Realized spread/volatility exceeds normal regime baseline.',
      potentialConsequences: 'Non-reducing aggressive entries throttled; uncertainty penalty widened.',
      recommendedNextAction: 'Inspect market data diagnostics and run stress scenario drill.',
      status: 'ACTIVE',
      sourceTag: 'CURRENT',
    });
  }

  if (situations.length === 0) {
    situations.push({
      situationId: `SIT-NOMINAL-${ctx.snapshotId}`,
      schemaVersion: AACI_SCHEMA_VERSION,
      category: 'SYSTEM',
      title: `System operating nominally in ${input.operatingMode} mode (Live trading hard-locked)`,
      severity: 'INFO',
      detectedAtUtc: ctx.capturedAtUtc,
      detectedAtEat: ctx.capturedAtEat,
      affectedComponents: ['MasterCommandCentre', 'RiskGuardian'],
      evidenceRefs: [ctx.snapshotId],
      confidencePct: 99,
      uncertaintyNote: 'All G1-G5 gates passing and audit chain verified.',
      potentialConsequences: 'No active operational disruptions detected.',
      recommendedNextAction: 'Continue autonomous Paper/Shadow monitoring.',
      status: 'MONITORING',
      sourceTag: 'CURRENT',
    });
  }

  return situations;
}

export function evaluatePredictiveAlertsWithDeduplication(params: {
  input: AaciTelemetryAggregationInput;
  ctx: AaciContextSnapshot;
  existingAlerts: AaciPredictiveAlert[];
  cooldownMs?: number;
}): {
  activeAlerts: AaciPredictiveAlert[];
  raised: AaciPredictiveAlert[];
  escalated: AaciPredictiveAlert[];
  resolved: AaciPredictiveAlert[];
} {
  const nowMs = params.input.nowMs ?? Date.now();
  const cooldownMs = params.cooldownMs ?? 120_000;
  const dual = formatDualTimestamps(nowMs);
  const expiresAtUtc = new Date(nowMs + 30 * 60_000).toISOString();
  const cooldownUntilUtc = new Date(nowMs + cooldownMs).toISOString();

  type CandidateAlertSpec = {
    condition: AaciPredictiveAlert['condition'];
    title: string;
    triggeringCondition: string;
    supportingEvidence: string[];
    severity: AaciSeverity;
    confidencePct: number;
    isForecast: boolean;
    affectedComponents: string[];
    recommendedInvestigation: string;
    resolutionCondition: string;
  };

  const candidates: CandidateAlertSpec[] = [];
  const inp = params.input;

  if (!inp.auditChainValid) {
    candidates.push({
      condition: 'SECURITY_INCIDENT',
      title: 'SHA-256 Audit Chain Verification Fault',
      triggeringCondition: 'auditChainValid === false',
      supportingEvidence: [`Checked events=${inp.auditCheckedEventsCount}`, params.ctx.snapshotId],
      severity: 'CRITICAL',
      confidencePct: 100,
      isForecast: false,
      affectedComponents: ['AuditLedger', 'SecurityControl'],
      recommendedInvestigation: 'Run Security Monitoring Agent immediately.',
      resolutionCondition: 'Audit chain verification passes across all retained envelopes.',
    });
  }
  if (inp.unknownOrdersCount > 0) {
    candidates.push({
      condition: 'EXECUTION_ERROR_BURST',
      title: `Order State Unknown (${inp.unknownOrdersCount} unresolved)`,
      triggeringCondition: 'unknownOrdersCount > 0',
      supportingEvidence: [`UnknownOrders=${inp.unknownOrdersCount}`, params.ctx.snapshotId],
      severity: 'CRITICAL',
      confidencePct: 99,
      isForecast: false,
      affectedComponents: ['ShadowOMS', 'RiskGuardian'],
      recommendedInvestigation: 'Reconcile uncertain symbol orders with broker drop-copy.',
      resolutionCondition: 'Zero orders remain in UNKNOWN state.',
    });
  }
  if (inp.openDriftCount > 0) {
    candidates.push({
      condition: 'RECONCILIATION_ANOMALY',
      title: `Broker Position Drift Detected (${inp.openDriftCount} open items)`,
      triggeringCondition: 'openDriftCount > 0',
      supportingEvidence: [`OpenDrift=${inp.openDriftCount}`, `Recon=${inp.reconCompletenessPct}%`],
      severity: 'WARNING',
      confidencePct: 94,
      isForecast: false,
      affectedComponents: ['BrokerAdapters', 'FinancialLedger'],
      recommendedInvestigation: 'Trigger Broker Connectivity Agent and reconciliation sweep.',
      resolutionCondition: 'openDriftCount returns to 0.',
    });
  }
  if (inp.volatilityShockGuardActive) {
    candidates.push({
      condition: 'VOLATILITY_SHOCK',
      title: `Volatility Shock Forecast / Guard Active on ${inp.symbol}`,
      triggeringCondition: `garchVol=${inp.garchAnnualizedVolPct.toFixed(1)}% or spread=${inp.spreadBps.toFixed(1)}bps`,
      supportingEvidence: [`GARCH=${inp.garchAnnualizedVolPct.toFixed(1)}%`, `Spread=${inp.spreadBps.toFixed(1)}bps`],
      severity: 'CRITICAL',
      confidencePct: 89,
      isForecast: true,
      affectedComponents: ['ARATE', 'RiskGuardian'],
      recommendedInvestigation: 'Review Market Investigation Agent & run volatility stress drill.',
      resolutionCondition: 'Spread <= 35 bps and GARCH volatility normalizes below 2.2x baseline.',
    });
  }
  if (!inp.calibrationPassed) {
    candidates.push({
      condition: 'CALIBRATION_DETERIORATION',
      title: `Forecast Calibration Warning (ECE=${inp.ece}, N=${inp.sampleSize})`,
      triggeringCondition: 'ECE > 0.05 or sampleSize < 30',
      supportingEvidence: [`ECE=${inp.ece}`, `N=${inp.sampleSize}`],
      severity: 'WARNING',
      confidencePct: 88,
      isForecast: true,
      affectedComponents: ['MathematicalIntelligence'],
      recommendedInvestigation: 'Prepare walk-forward recalibration in Research Lab.',
      resolutionCondition: 'ECE <= 0.05 across >= 30 out-of-sample trials.',
    });
  }
  if (inp.featureDriftWarningCount > 0) {
    candidates.push({
      condition: 'FEATURE_DRIFT',
      title: `Predictive Feature Drift Detected (${inp.featureDriftWarningCount} metrics)`,
      triggeringCondition: 'featureDriftWarningCount > 0',
      supportingEvidence: [`DriftingFeatures=${inp.featureDriftWarningCount}`],
      severity: 'WARNING',
      confidencePct: 82,
      isForecast: true,
      affectedComponents: ['QuantAnalytics', 'LearningGovernance'],
      recommendedInvestigation: 'Run Learning & Model Governance Agent.',
      resolutionCondition: 'All feature PSI metrics return below warning threshold.',
    });
  }
  if (params.ctx.dataStale) {
    candidates.push({
      condition: 'STALE_MARKET_DATA',
      title: `Stale / Discontinuous Market Data on ${inp.symbol}`,
      triggeringCondition: `marketDataAgeMs=${inp.marketDataAgeMs}ms, continuity=${inp.sequenceContinuity}`,
      supportingEvidence: [`Age=${inp.marketDataAgeMs}ms`, `Continuity=${inp.sequenceContinuity}`],
      severity: 'WARNING',
      confidencePct: 93,
      isForecast: false,
      affectedComponents: ['MarketDataPipeline'],
      recommendedInvestigation: 'Run Data Quality Agent feed diagnostic.',
      resolutionCondition: 'Sequence continuity CONTINUOUS and feed age < 30s.',
    });
  }
  if (inp.drawdownPct >= 3) {
    candidates.push({
      condition: 'DRAWDOWN_APPROACH',
      title: `Portfolio Drawdown Approaching Policy Threshold (${inp.drawdownPct}%)`,
      triggeringCondition: `drawdownPct >= 3% (current ${inp.drawdownPct}%)`,
      supportingEvidence: [`DrawdownPct=${inp.drawdownPct}%`, `DailyPnl=$${Math.round(inp.dailyPnlUsd)}`],
      severity: inp.drawdownPct >= 6 ? 'CRITICAL' : 'WARNING',
      confidencePct: 91,
      isForecast: true,
      affectedComponents: ['PortfolioRisk', 'RiskGuardian'],
      recommendedInvestigation: 'Run Risk Investigation Agent and review capital risk budget.',
      resolutionCondition: 'Drawdown recovers below 2.5%.',
    });
  }

  const byFingerprint = new Map<string, AaciPredictiveAlert>();
  for (const existing of params.existingAlerts) {
    byFingerprint.set(existing.fingerprint, { ...existing });
  }

  const raised: AaciPredictiveAlert[] = [];
  const escalated: AaciPredictiveAlert[] = [];
  const resolved: AaciPredictiveAlert[] = [];
  const activeFingerprints = new Set<string>();

  for (const spec of candidates) {
    const fingerprint = `${spec.condition}:${spec.affectedComponents.join(',')}`;
    activeFingerprints.add(fingerprint);
    const prev = byFingerprint.get(fingerprint);

    if (!prev || prev.status === 'RESOLVED' || prev.status === 'EXPIRED') {
      const alert: AaciPredictiveAlert = {
        alertId: `ALT-${sha256Hex(`${fingerprint}:${nowMs}`).slice(0, 8).toUpperCase()}`,
        fingerprint,
        schemaVersion: AACI_SCHEMA_VERSION,
        condition: spec.condition,
        title: spec.title,
        triggeringCondition: spec.triggeringCondition,
        supportingEvidence: spec.supportingEvidence,
        severity: spec.severity,
        confidencePct: spec.confidencePct,
        isForecast: spec.isForecast,
        kindLabel: spec.isForecast ? 'FORECAST_WARNING' : 'ACTIVE_INCIDENT',
        detectedAtUtc: dual.utcIso,
        detectedAtEat: dual.eatIso,
        lastUpdatedAtUtc: dual.utcIso,
        cooldownUntilUtc,
        expiresAtUtc,
        escalationCount: 0,
        affectedComponents: spec.affectedComponents,
        recommendedInvestigation: spec.recommendedInvestigation,
        resolutionCondition: spec.resolutionCondition,
        status: 'ACTIVE',
      };
      byFingerprint.set(fingerprint, alert);
      raised.push(alert);
    } else {
      const parsedCooldownMs = Date.parse(prev.cooldownUntilUtc);
      const cooldownMsLeft = Number.isFinite(parsedCooldownMs) ? parsedCooldownMs - nowMs : 0;
      const severityEscalated =
        (prev.severity === 'INFO' && spec.severity !== 'INFO') ||
        (prev.severity === 'WARNING' && spec.severity === 'CRITICAL');

      if (severityEscalated || cooldownMsLeft <= 0) {
        const updated: AaciPredictiveAlert = {
          ...prev,
          title: spec.title,
          triggeringCondition: spec.triggeringCondition,
          supportingEvidence: spec.supportingEvidence,
          severity: severityEscalated ? spec.severity : prev.severity,
          confidencePct: spec.confidencePct,
          lastUpdatedAtUtc: dual.utcIso,
          cooldownUntilUtc,
          expiresAtUtc,
          escalationCount: severityEscalated ? prev.escalationCount + 1 : prev.escalationCount,
          status: severityEscalated ? 'ESCALATED' : prev.status,
        };
        byFingerprint.set(fingerprint, updated);
        if (severityEscalated) {
          escalated.push(updated);
        }
      }
    }
  }

  for (const [fp, existing] of byFingerprint.entries()) {
    if (
      (existing.status === 'ACTIVE' || existing.status === 'ESCALATED') &&
      !activeFingerprints.has(fp)
    ) {
      const parsedExpMs = Date.parse(existing.expiresAtUtc);
      const closed: AaciPredictiveAlert = {
        ...existing,
        status: !Number.isFinite(parsedExpMs) || parsedExpMs <= nowMs ? 'EXPIRED' : 'RESOLVED',
        lastUpdatedAtUtc: dual.utcIso,
      };
      byFingerprint.set(fp, closed);
      resolved.push(closed);
    }
  }

  const all = Array.from(byFingerprint.values()).sort(
    (a, b) => Date.parse(b.lastUpdatedAtUtc) - Date.parse(a.lastUpdatedAtUtc)
  );
  return {
    activeAlerts: all.slice(0, 60),
    raised,
    escalated,
    resolved,
  };
}

// ---------------------------------------------------------------------------
// AACI-004 Recommendation Engine (Ranked by Safety, Urgency, Materiality, Evidence)
// ---------------------------------------------------------------------------

export function generateSafetyRankedRecommendations(params: {
  ctx: AaciContextSnapshot;
  input: AaciTelemetryAggregationInput;
  alerts: AaciPredictiveAlert[];
  existingRecommendations: AaciRecommendation[];
}): AaciRecommendation[] {
  const nowMs = params.input.nowMs ?? Date.now();
  const dual = formatDualTimestamps(nowMs);
  const expiresAtUtc = new Date(nowMs + 45 * 60_000).toISOString();

  const existingByKey = new Map<string, AaciRecommendation>();
  for (const r of params.existingRecommendations) {
    if (r.decisionState === 'PENDING' && Date.parse(r.expiresAtUtc) > nowMs) {
      existingByKey.set(`${r.recommendationClass}:${r.mappedCommandType ?? r.title}`, r);
    }
  }

  const list: AaciRecommendation[] = [];

  const pushRec = (spec: {
    key: string;
    recommendationClass: AaciRecommendation['recommendationClass'];
    title: string;
    proposedAction: string;
    mappedCommandType: AaciProposalCommandType | null;
    mappedParams: Record<string, unknown>;
    reason: string;
    supportingEvidence: string[];
    expectedBenefit: string;
    potentialDownside: string;
    uncertainty: string;
    confidencePct: number | null;
    confidenceMethodology: string;
    requiredPermissions: string[];
    affectedComponents: string[];
    approvalRequirement: AaciRecommendation['approvalRequirement'];
    safetyPriorityScore: number;
    urgencyScore: number;
    materialityScore: number;
    evidenceQualityScore: number;
    verificationCriteria: string;
  }) => {
    const existing = existingByKey.get(spec.key);
    if (existing) {
      list.push(existing);
      return;
    }
    const compositeRankScore = Number(
      (
        spec.safetyPriorityScore * 0.42 +
        spec.urgencyScore * 0.28 +
        spec.materialityScore * 0.18 +
        spec.evidenceQualityScore * 0.12
      ).toFixed(2)
    );
    list.push({
      recommendationId: `REC-${sha256Hex(`${spec.key}:${nowMs}`).slice(0, 8).toUpperCase()}`,
      schemaVersion: AACI_SCHEMA_VERSION,
      recommendationClass: spec.recommendationClass,
      title: spec.title,
      proposedAction: spec.proposedAction,
      mappedCommandType: spec.mappedCommandType,
      mappedParams: spec.mappedParams,
      reason: spec.reason,
      supportingEvidence: spec.supportingEvidence,
      expectedBenefit: spec.expectedBenefit,
      potentialDownside: spec.potentialDownside,
      uncertainty: spec.uncertainty,
      confidencePct: spec.confidencePct,
      confidenceMethodology: spec.confidenceMethodology,
      requiredPermissions: spec.requiredPermissions,
      affectedComponents: spec.affectedComponents,
      approvalRequirement: spec.approvalRequirement,
      safetyPriorityScore: spec.safetyPriorityScore,
      urgencyScore: spec.urgencyScore,
      materialityScore: spec.materialityScore,
      evidenceQualityScore: spec.evidenceQualityScore,
      compositeRankScore,
      createdAtUtc: dual.utcIso,
      createdAtEat: dual.eatIso,
      expiresAtUtc,
      verificationCriteria: spec.verificationCriteria,
      decisionState: 'PENDING',
    });
  };

  if (params.input.unknownOrdersCount > 0 || params.input.openDriftCount > 0) {
    pushRec({
      key: `RISK:RequestBrokerReconciliation`,
      recommendationClass: 'RISK',
      title: 'Reconcile Open Broker Drift & Unknown Order State',
      proposedAction: 'Run immediate broker drop-copy reconciliation across active adapters.',
      mappedCommandType: 'RequestBrokerReconciliation',
      mappedParams: {},
      reason: `${params.input.openDriftCount} open drift items / ${params.input.unknownOrdersCount} unknown orders detected.`,
      supportingEvidence: [params.ctx.snapshotId, `OpenDrift=${params.input.openDriftCount}`],
      expectedBenefit: 'Restores authoritative position sync and clears symbol halts safely.',
      potentialDownside: 'Minor API polling load during adapter drop-copy sweep.',
      uncertainty: 'External sandbox adapter may take 1-2s to confirm order disposition.',
      confidencePct: 95,
      confidenceMethodology: 'Deterministic ledger-vs-adapter variance check.',
      requiredPermissions: ['BROKER_RECONCILE', 'AACI_APPROVE'],
      affectedComponents: ['BrokerAdapters', 'ShadowOMS', 'FinancialLedger'],
      approvalRequirement: 'OWNER_OR_RISK_APPROVAL',
      safetyPriorityScore: 98,
      urgencyScore: 95,
      materialityScore: 92,
      evidenceQualityScore: 96,
      verificationCriteria: 'Open drift count equals 0 and reconciliation status reports RECONCILED.',
    });
  }

  if (params.input.volatilityShockGuardActive || params.input.drawdownPct >= 2.5) {
    pushRec({
      key: `RISK:RunPortfolioStressDrill`,
      recommendationClass: 'RISK',
      title: 'Execute Volatility Expansion Stress Drill',
      proposedAction: `Run non-destructive portfolio stress simulation (VOL_EXPANSION_2_5X) on ${params.input.symbol}.`,
      mappedCommandType: 'RunPortfolioStressDrill',
      mappedParams: { scenarioId: 'VOL_EXPANSION_2_5X', symbol: params.input.symbol },
      reason: 'Volatility shock guard active or drawdown elevated.',
      supportingEvidence: [`GARCH=${params.input.garchAnnualizedVolPct.toFixed(1)}%`, `DD=${params.input.drawdownPct}%`],
      expectedBenefit: 'Quantifies tail loss and CVaR99 survival margin before exposure grows.',
      potentialDownside: 'None (purely simulated portfolio stress test).',
      uncertainty: 'Stress shocks assume correlated cross-asset beta spikes.',
      confidencePct: 90,
      confidenceMethodology: 'CEI multi-factor tail-stress evaluator.',
      requiredPermissions: ['RISK_STRESS_TEST', 'AACI_OPERATE'],
      affectedComponents: ['RiskGuardian', 'CapitalExposureIntelligence'],
      approvalRequirement: 'OPERATOR_CONFIRMATION',
      safetyPriorityScore: 92,
      urgencyScore: 86,
      materialityScore: 88,
      evidenceQualityScore: 91,
      verificationCriteria: 'CEI survival monitor outputs quantized riskBudgetMultiplier without breach.',
    });
  }

  if (!params.input.calibrationPassed) {
    pushRec({
      key: `RESEARCH:PrepareResearchExperiment`,
      recommendationClass: 'RESEARCH',
      title: 'Prepare Out-of-Sample Calibration Experiment',
      proposedAction: `Stage walk-forward validation experiment for ${params.input.symbol} in Research Lab.`,
      mappedCommandType: 'PrepareResearchExperiment',
      mappedParams: { symbol: params.input.symbol },
      reason: `Calibration gate currently blocks posterior emission (ECE=${params.input.ece}, N=${params.input.sampleSize}).`,
      supportingEvidence: [`ECE=${params.input.ece}`, `N=${params.input.sampleSize}`],
      expectedBenefit: 'Increases calibrated out-of-sample evidence without risking paper or live capital.',
      potentialDownside: 'Zero capital risk (isolated research sandbox only).',
      uncertainty: 'Historical sample sufficiency depends on dataset manifest length.',
      confidencePct: 87,
      confidenceMethodology: 'ECE <= 0.05 & N >= 30 statistical gate.',
      requiredPermissions: ['STRATEGY_BACKTEST', 'AACI_OPERATE'],
      affectedComponents: ['ResearchLab', 'MathematicalIntelligence'],
      approvalRequirement: 'OPERATOR_CONFIRMATION',
      safetyPriorityScore: 84,
      urgencyScore: 70,
      materialityScore: 76,
      evidenceQualityScore: 90,
      verificationCriteria: 'Validation experiment completes with walk-forward Sharpe & calibration report.',
    });
  }

  if (params.ctx.dataStale || params.ctx.sourceConflict) {
    pushRec({
      key: `INVESTIGATION:RunDiagnostic`,
      recommendationClass: 'INVESTIGATION',
      title: 'Run Market Data & Source Conflict Diagnostic',
      proposedAction: `Diagnose feed latency, sequence gaps, and source conflicts for ${params.input.symbol}.`,
      mappedCommandType: 'RunDiagnostic',
      mappedParams: { scope: 'MARKET_DATA_AND_FEEDS', symbol: params.input.symbol },
      reason: params.ctx.sourceConflict
        ? 'Conflicting telemetry detected between market feed health and continuity/reconciliation.'
        : 'Market data age or sequence continuity triggered staleness notice.',
      supportingEvidence: [params.ctx.snapshotId, `Age=${params.input.marketDataAgeMs}ms`],
      expectedBenefit: 'Pinpoints degraded connector or sequence gap before stale pricing impacts analytics.',
      potentialDownside: 'Read-only diagnostic overhead (< 10ms).',
      uncertainty: 'Upstream public feed throttling may require fallback mode.',
      confidencePct: 92,
      confidenceMethodology: 'Sequence & collar deterministic check.',
      requiredPermissions: ['AACI_OPERATE'],
      affectedComponents: ['MarketInfrastructure', 'DataQualityAgent'],
      approvalRequirement: 'OPERATOR_CONFIRMATION',
      safetyPriorityScore: 88,
      urgencyScore: 84,
      materialityScore: 75,
      evidenceQualityScore: 93,
      verificationCriteria: 'Diagnostic report confirms feed status and resolves source conflict.',
    });
  }

  // Always offer at least one clean informational/research action if nominal
  if (list.length === 0) {
    pushRec({
      key: `RESEARCH:StepIsolatedReplay`,
      recommendationClass: 'RESEARCH',
      title: 'Advance Isolated Deterministic Replay Verification',
      proposedAction: `Step isolated replay 5 bars on ${params.input.symbol} to verify deterministic reproducibility.`,
      mappedCommandType: 'StepIsolatedReplay',
      mappedParams: { symbol: params.input.symbol, steps: 5 },
      reason: 'System posture is nominal; advancing isolated replay strengthens continuous audit evidence.',
      supportingEvidence: [params.ctx.snapshotId, `Replay=${params.input.replayStatus}`],
      expectedBenefit: 'Verifies replay determinism without mutating Paper or Shadow accounts.',
      potentialDownside: 'None (isolated replay ledger).',
      uncertainty: 'Deterministic over seeded historical bars.',
      confidencePct: 96,
      confidenceMethodology: 'Deterministic SHA-256 replay digest check.',
      requiredPermissions: ['AACI_OPERATE'],
      affectedComponents: ['ResearchLab', 'ReplayEngine'],
      approvalRequirement: 'OPERATOR_CONFIRMATION',
      safetyPriorityScore: 72,
      urgencyScore: 45,
      materialityScore: 60,
      evidenceQualityScore: 95,
      verificationCriteria: 'Replay cursor advances cleanly with matching reproducibility digest.',
    });
  }

  const archived = params.existingRecommendations.filter(
    (r) => r.decisionState !== 'PENDING'
  );
  const rankedPending = list.sort((a, b) => b.compositeRankScore - a.compositeRankScore);
  return [...rankedPending, ...archived.slice(0, 20)].slice(0, 40);
}

// ---------------------------------------------------------------------------
// AACI-007 Adaptive Interface Context State Selector
// ---------------------------------------------------------------------------

export function selectAaciInterfaceState(params: {
  ctx: AaciContextSnapshot;
  killSwitchState: string;
  alerts: AaciPredictiveAlert[];
  openInvestigationCount: number;
  userDensityOverride: AaciDensityMode | null;
}): {
  contextState: AaciInterfaceContextState;
  recommendedDensity: AaciDensityMode;
  effectiveDensity: AaciDensityMode;
  alwaysVisibleSafeguards: string[];
  reason: string;
} {
  const activeCritical = params.alerts.filter(
    (a) => (a.status === 'ACTIVE' || a.status === 'ESCALATED') && a.severity === 'CRITICAL'
  ).length;
  const activeWarning = params.alerts.filter(
    (a) => (a.status === 'ACTIVE' || a.status === 'ESCALATED') && a.severity === 'WARNING'
  ).length;

  let contextState: AaciInterfaceContextState = 'NORMAL';
  let recommendedDensity: AaciDensityMode = 'STANDARD';
  let reason = 'All telemetry nominal and Risk Guardian armed.';

  if (params.killSwitchState === 'RECOVERY_PENDING') {
    contextState = 'RECOVERY';
    recommendedDensity = 'INVESTIGATION';
    reason = 'Kill Switch recovery requires operator verification & reconciliation.';
  } else if (params.killSwitchState !== 'ARMED' || activeCritical > 0 || params.ctx.overallHealth === 'CRITICAL') {
    contextState = 'CRITICAL';
    recommendedDensity = 'DETAILED';
    reason = `${activeCritical} critical alert(s) or Risk Guardian halt active.`;
  } else if (params.ctx.dataStale || params.ctx.contextIncomplete || params.ctx.sourceConflict) {
    contextState = 'DEGRADED';
    recommendedDensity = 'DETAILED';
    reason = 'Data staleness, incomplete context, or source conflict detected.';
  } else if (params.openInvestigationCount > 0) {
    contextState = 'INVESTIGATION';
    recommendedDensity = 'INVESTIGATION';
    reason = `${params.openInvestigationCount} active agent investigation(s) in progress.`;
  } else if (activeWarning > 0 || params.ctx.overallHealth === 'DEGRADED') {
    contextState = 'ATTENTION';
    recommendedDensity = 'STANDARD';
    reason = `${activeWarning} warning condition(s) warrant supervisory attention.`;
  }

  return {
    contextState,
    recommendedDensity,
    effectiveDensity: params.userDensityOverride ?? recommendedDensity,
    // Spec AACI-G23: critical alerts, emergency controls, authorization locks, and failed safeguards
    // MUST remain visible regardless of COMPACT density!
    alwaysVisibleSafeguards: [
      'LIVE_TRADING_LOCK_BANNER',
      'KILL_SWITCH_EMERGENCY_CONTROL',
      'CRITICAL_ALERTS_AND_RECONCILIATION_WARNINGS',
      'FAILED_RISK_SAFEGUARDS_AND_AUTHORIZATION_LOCKS',
    ],
    reason,
  };
}

// ---------------------------------------------------------------------------
// AACI-008 & AACI-009 Approval Digest & 12-State Command Lifecycle Helpers
// ---------------------------------------------------------------------------

export function computeCommandOperationDigest(params: {
  commandType: AaciProposalCommandType;
  targetScope: string;
  parameters: Record<string, unknown>;
}): string {
  return sha256Hex(
    canonicalJsonStringify({
      commandType: params.commandType,
      targetScope: params.targetScope,
      parameters: params.parameters,
    })
  );
}

export function validateHumanApprovalForCommand(params: {
  command: AaciCommandOutcomeRecord;
  approval: AaciHumanApprovalRecord;
  nowMs?: number;
}): { valid: boolean; reason?: string } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.approval.consumed) {
    return { valid: false, reason: 'APPROVAL_REPLAY_BLOCKED: Approval token already consumed.' };
  }
  if (params.approval.commandId !== params.command.commandId) {
    return { valid: false, reason: 'APPROVAL_MISMATCH: Approval does not match commandId.' };
  }
  const expectedDigest = computeCommandOperationDigest({
    commandType: params.command.commandType,
    targetScope: params.command.targetScope,
    parameters: params.command.parameters,
  });
  if (params.approval.operationDigest !== expectedDigest) {
    return {
      valid: false,
      reason: 'APPROVAL_PARAMETER_TAMPERING: Command parameters changed after approval digest.',
    };
  }
  const approvalExpMs = Date.parse(params.approval.expiresAtUtc);
  if (!Number.isFinite(approvalExpMs) || approvalExpMs <= nowMs) {
    return { valid: false, reason: 'APPROVAL_EXPIRED: Human approval window expired.' };
  }
  const commandExpMs = Date.parse(params.command.expiresAtUtc);
  if (!Number.isFinite(commandExpMs) || commandExpMs <= nowMs) {
    return { valid: false, reason: 'COMMAND_EXPIRED: Command proposal validity window expired.' };
  }
  return { valid: true };
}

export function appendCommandTransition(
  cmd: AaciCommandOutcomeRecord,
  nextState: AaciCommandOutcomeState,
  actor: string,
  detail: string,
  nowMs: number = Date.now()
): AaciCommandOutcomeRecord {
  const dual = formatDualTimestamps(nowMs);
  return {
    ...cmd,
    state: nextState,
    updatedAtUtc: dual.utcIso,
    history: [
      ...cmd.history,
      {
        state: nextState,
        atUtc: dual.utcIso,
        atEat: dual.eatIso,
        actor,
        detail,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// AACI-010 Feedback & Performance Evaluation
// ---------------------------------------------------------------------------

export function evaluateAaciFeedbackMetrics(params: {
  records: AaciFeedbackRecord[];
  recommendations: AaciRecommendation[];
  agentTasks: Array<{ state: string; durationMs?: number }>;
}): AaciFeedbackMetrics {
  const alertFeedback = params.records.filter((r) => r.targetType === 'ALERT');
  const alertTruePositives = alertFeedback.filter((r) => r.verdict === 'USEFUL').length;
  const alertFalsePositives = alertFeedback.filter((r) => r.verdict === 'FALSE_POSITIVE').length;
  const alertDenom = alertTruePositives + alertFalsePositives;

  const diagFeedback = params.records.filter((r) => r.targetType === 'DIAGNOSTIC');
  const diagSuccess = diagFeedback.filter((r) => r.verdict === 'USEFUL').length;

  const decidedRecs = params.recommendations.filter(
    (r) => r.decisionState === 'ACCEPTED' || r.decisionState === 'REJECTED'
  );
  const acceptedRecs = decidedRecs.filter((r) => r.decisionState === 'ACCEPTED').length;
  const rejectedRecs = decidedRecs.filter((r) => r.decisionState === 'REJECTED').length;

  const terminalTasks = params.agentTasks.filter(
    (t) => t.state === 'COMPLETED' || t.state === 'FAILED'
  );
  const completedTasks = terminalTasks.filter((t) => t.state === 'COMPLETED').length;

  return {
    totalFeedbackCount: params.records.length,
    alertPrecisionPct: alertDenom > 0 ? Number(((alertTruePositives / alertDenom) * 100).toFixed(1)) : null,
    falsePositiveRatePct: alertDenom > 0 ? Number(((alertFalsePositives / alertDenom) * 100).toFixed(1)) : null,
    missedIncidentCount: params.records.filter((r) => r.verdict === 'MISSED_INCIDENT').length,
    recommendationAcceptanceRatePct:
      decidedRecs.length > 0 ? Number(((acceptedRecs / decidedRecs.length) * 100).toFixed(1)) : null,
    recommendationRejectionRatePct:
      decidedRecs.length > 0 ? Number(((rejectedRecs / decidedRecs.length) * 100).toFixed(1)) : null,
    diagnosticSuccessRatePct:
      diagFeedback.length > 0 ? Number(((diagSuccess / diagFeedback.length) * 100).toFixed(1)) : null,
    agentTaskCompletionRatePct:
      terminalTasks.length > 0 ? Number(((completedTasks / terminalTasks.length) * 100).toFixed(1)) : null,
    userCorrectionCount: params.records.filter((r) => r.verdict === 'USER_CORRECTED').length,
    meanRecoveryTimeSec: null,
    epistemicNote:
      params.records.length === 0
        ? 'UNVERIFIED: Zero operator feedback ratings logged yet; ratios appear once feedback is submitted.'
        : 'Computed strictly from recorded operator verdicts and terminal task/recommendation records.',
  };
}

export function buildAaciComponentRegistry(params: {
  hasLiveAaciProjection: boolean;
  testsVerified?: boolean;
}): AaciComponentRegistryEntry[] {
  const status: AaciComponentRegistryEntry['status'] = params.testsVerified
    ? 'VERIFIED'
    : params.hasLiveAaciProjection
    ? 'IMPLEMENTED_UNVERIFIED'
    : 'PLANNED';

  return [
    { componentId: 'AACI-001', name: 'Context Aggregation Engine (12 Categories)', category: 'ENGINE', status, evidence: 'Live aggregation from runtime telemetry, ARATE, Risk Guardian, Financial Ledger, and Security Audit.' },
    { componentId: 'AACI-002', name: 'Situation Awareness Engine', category: 'ENGINE', status, evidence: 'Structured situation assessments with evidence refs and epistemic uncertainty.' },
    { componentId: 'AACI-003', name: 'Predictive Alert Engine (20 Conditions)', category: 'ENGINE', status, evidence: 'Deduplicated, cooldown-governed forecast vs incident classifier.' },
    { componentId: 'AACI-004', name: 'Safety-Ranked Recommendation Engine', category: 'ENGINE', status, evidence: 'Composite ranking weighted by safety, urgency, materiality, and evidence.' },
    { componentId: 'AACI-005', name: 'Natural Language Command Interface', category: 'ENGINE', status, evidence: 'Typed intent parser, ambiguity clarifier, and prompt-injection guardrail.' },
    { componentId: 'AACI-006', name: 'Agent Orchestration Engine (12 Agents)', category: 'ENGINE', status, evidence: 'Bounded tool-allowlisted agents with RBAC & FSM isolation.' },
    { componentId: 'AACI-007', name: 'Adaptive Interface Engine', category: 'UI_REGION', status, evidence: 'Context state selector & non-concealable safety controls across COMPACT..INVESTIGATION.' },
    { componentId: 'AACI-008', name: 'Human Authority Interface', category: 'SECURITY_CONTROL', status, evidence: 'Server-validated, single-use digest-bound approvals with anti-replay.' },
    { componentId: 'AACI-009', name: 'Command Outcome Engine (12-State FSM)', category: 'ENGINE', status, evidence: 'Non-optimistic lifecycle tracking including UNKNOWN_PENDING_RECONCILIATION.' },
    { componentId: 'AACI-010', name: 'Intelligence Feedback Engine', category: 'ENGINE', status, evidence: 'Operator verdict tracking across alerts, diagnostics, and recommendations.' },
  ];
}
