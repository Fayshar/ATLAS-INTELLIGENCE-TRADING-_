// Pure Domain Layer — Central Orchestrator & Architectural Governance (Blueprint v1.0, p.5–16)
// Zero I/O, Zero process.env, Zero framework imports.
// Responsibilities:
// 1. Maintain registry of all 10 ATLAS operational divisions & core subsystems.
// 2. Validate division dependency DAG & prevent separation-of-duties bypasses.
// 3. Enforce strict 11-stage Decision Pipeline (OBSERVE -> ... -> LEARN; Risk Guardian never bypassed).
// 4. Compute canonical 6-state System Health (HEALTHY | DEGRADED | WARNING | FAILED | RECOVERING | HALTED).

export type AtlasDivisionId =
  | '01_MARKET_INTELLIGENCE'
  | '02_RESEARCH_DISCOVERY'
  | '03_RELATIONSHIP_INTELLIGENCE'
  | '04_ANALYTICAL_INTELLIGENCE'
  | '05_STRATEGY_INTELLIGENCE'
  | '06_DECISION_INTELLIGENCE'
  | '07_RISK_GUARDIAN'
  | '08_EXECUTION_INTELLIGENCE'
  | '09_PORTFOLIO_INTELLIGENCE'
  | '10_LEARNING_EVOLUTION';

export type AtlasSystemHealthState =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'WARNING'
  | 'FAILED'
  | 'RECOVERING'
  | 'HALTED';

export type PipelineStage =
  | 'OBSERVE'
  | 'VALIDATE'
  | 'CONTEXTUALIZE'
  | 'ANALYZE'
  | 'COMPETE'
  | 'DECIDE'
  | 'AUTHORIZE'
  | 'EXECUTE'
  | 'RECONCILE'
  | 'MONITOR'
  | 'LEARN';

export const CANONICAL_PIPELINE_STAGES: readonly PipelineStage[] = [
  'OBSERVE',
  'VALIDATE',
  'CONTEXTUALIZE',
  'ANALYZE',
  'COMPETE',
  'DECIDE',
  'AUTHORIZE',
  'EXECUTE',
  'RECONCILE',
  'MONITOR',
  'LEARN',
];

export interface DivisionRegistration {
  divisionId: AtlasDivisionId;
  order: number;
  name: string;
  canonicalDirectory: string;
  authoritativeDataOwned: readonly string[];
  sourceModules: readonly string[];
  allowedUpstreamDivisions: readonly AtlasDivisionId[];
  canGrantRiskAuthorization: boolean;
  canDispatchBrokerOrders: boolean;
  canMutateLiveStrategy: boolean;
}

export const ATLAS_DIVISION_REGISTRY: readonly DivisionRegistration[] = [
  {
    divisionId: '01_MARKET_INTELLIGENCE',
    order: 1,
    name: 'Market Intelligence',
    canonicalDirectory: 'ATLAS/divisions/market_intelligence',
    authoritativeDataOwned: ['Instruments', 'MarketObservations', 'FeedHealthState', 'SessionCalendar'],
    sourceModules: [
      'src/domain/marketInfrastructure.ts',
      'src/domain/arateEngine.ts',
      'src/domain/soiEngine.ts',
      'src/domain/soiContracts.ts',
    ],
    allowedUpstreamDivisions: [],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '02_RESEARCH_DISCOVERY',
    order: 2,
    name: 'Research & Discovery',
    canonicalDirectory: 'ATLAS/divisions/research_discovery',
    authoritativeDataOwned: ['ResearchExperiments', 'WalkForwardReports', 'ValidationGates'],
    sourceModules: ['src/domain/strategyBacktester.ts', 'src/domain/quantAnalytics.ts'],
    allowedUpstreamDivisions: ['01_MARKET_INTELLIGENCE', '03_RELATIONSHIP_INTELLIGENCE', '10_LEARNING_EVOLUTION'],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '03_RELATIONSHIP_INTELLIGENCE',
    order: 3,
    name: 'Relationship Intelligence',
    canonicalDirectory: 'ATLAS/divisions/relationship_intelligence',
    authoritativeDataOwned: ['IntermarketPairs', 'CrossSessionRelations', 'CorrelationRegimes'],
    sourceModules: ['src/domain/adaptiveIntelligence.ts', 'src/domain/soiEngine.ts'],
    allowedUpstreamDivisions: ['01_MARKET_INTELLIGENCE'],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '04_ANALYTICAL_INTELLIGENCE',
    order: 4,
    name: 'Analytical Intelligence',
    canonicalDirectory: 'ATLAS/divisions/analytical_intelligence',
    authoritativeDataOwned: ['AnalyticalEvidence', 'OrderBlockFsmRecords', 'SmcSnapshots'],
    sourceModules: [
      'src/domain/alaiIntelligence.ts',
      'src/domain/ibfiIntelligence.ts',
      'src/domain/smcStructureEngine.ts',
      'src/domain/ciee/detectors.ts',
      'src/domain/ciee/orderBlockFsm.ts',
    ],
    allowedUpstreamDivisions: ['01_MARKET_INTELLIGENCE', '03_RELATIONSHIP_INTELLIGENCE'],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '05_STRATEGY_INTELLIGENCE',
    order: 5,
    name: 'Strategy Intelligence',
    canonicalDirectory: 'ATLAS/divisions/strategy_intelligence',
    authoritativeDataOwned: ['Strategies', 'StrategyLifecycleStates', 'SmsDecayMetrics'],
    sourceModules: [
      'src/domain/strategyOrchestrator.ts',
      'src/domain/liquiditySweepPocStrategies.ts',
      'src/domain/smsMonitor.ts',
      'ATLAS/divisions/strategy_intelligence/strategyLifecycle.ts',
    ],
    allowedUpstreamDivisions: [
      '01_MARKET_INTELLIGENCE',
      '02_RESEARCH_DISCOVERY',
      '03_RELATIONSHIP_INTELLIGENCE',
      '04_ANALYTICAL_INTELLIGENCE',
    ],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '06_DECISION_INTELLIGENCE',
    order: 6,
    name: 'Decision Intelligence',
    canonicalDirectory: 'ATLAS/divisions/decision_intelligence',
    authoritativeDataOwned: ['TradeDecisionsV1', 'ArbitrationDecisions', 'CieeDossiers'],
    sourceModules: [
      'src/domain/adaptiveIntelligence.ts',
      'src/domain/ciee/decisionLifecycle.ts',
      'src/domain/ciee/dossierBuilder.ts',
      'src/domain/contracts.ts',
    ],
    allowedUpstreamDivisions: [
      '01_MARKET_INTELLIGENCE',
      '03_RELATIONSHIP_INTELLIGENCE',
      '04_ANALYTICAL_INTELLIGENCE',
      '05_STRATEGY_INTELLIGENCE',
    ],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '07_RISK_GUARDIAN',
    order: 7,
    name: 'Risk Guardian (Independent)',
    canonicalDirectory: 'ATLAS/divisions/risk_guardian',
    authoritativeDataOwned: ['RiskAuthorizations', 'RiskRejections', 'KillSwitchState'],
    sourceModules: [
      'src/domain/riskAuthorization.ts',
      'src/domain/riskInvariants.ts',
      'src/domain/atlasCeiIntelligence.ts',
      'src/domain/portfolioSizing.ts',
      'src/domain/killSwitchFsm.ts',
    ],
    allowedUpstreamDivisions: ['01_MARKET_INTELLIGENCE', '06_DECISION_INTELLIGENCE', '09_PORTFOLIO_INTELLIGENCE'],
    canGrantRiskAuthorization: true,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '08_EXECUTION_INTELLIGENCE',
    order: 8,
    name: 'Execution Intelligence & OMS',
    canonicalDirectory: 'ATLAS/divisions/execution_intelligence',
    authoritativeDataOwned: ['Orders', 'OrderFsmRecords', 'ExecutionEvents', 'ReconciliationReports'],
    sourceModules: [
      'src/domain/orderLifecycleFsm.ts',
      'src/domain/brokerIntegration.ts',
      'src/domain/brokerCapabilityRegistry.ts',
    ],
    allowedUpstreamDivisions: ['01_MARKET_INTELLIGENCE', '07_RISK_GUARDIAN'],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: true,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '09_PORTFOLIO_INTELLIGENCE',
    order: 9,
    name: 'Portfolio Intelligence & Treasury',
    canonicalDirectory: 'ATLAS/divisions/portfolio_intelligence',
    authoritativeDataOwned: ['PortfolioPositions', 'FinancialLedger', 'CashTreasury', 'UraTaxEntries'],
    sourceModules: [
      'src/domain/paperTradingEngine.ts',
      'src/domain/mccTelemetry.ts',
      'src/domain/uraTaxLedger.ts',
    ],
    allowedUpstreamDivisions: ['01_MARKET_INTELLIGENCE', '08_EXECUTION_INTELLIGENCE'],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
  {
    divisionId: '10_LEARNING_EVOLUTION',
    order: 10,
    name: 'Learning & Evolution (Read/Propose Only)',
    canonicalDirectory: 'ATLAS/divisions/learning_evolution',
    authoritativeDataOwned: ['ExcursionLabels', 'DriftReports', 'PromotionProposals', 'AaciAssessments'],
    sourceModules: [
      'src/domain/aaciEngine.ts',
      'src/domain/excursionLabeler.ts',
      'src/domain/productionValidation.ts',
    ],
    allowedUpstreamDivisions: [
      '01_MARKET_INTELLIGENCE',
      '05_STRATEGY_INTELLIGENCE',
      '06_DECISION_INTELLIGENCE',
      '08_EXECUTION_INTELLIGENCE',
      '09_PORTFOLIO_INTELLIGENCE',
    ],
    canGrantRiskAuthorization: false,
    canDispatchBrokerOrders: false,
    canMutateLiveStrategy: false,
  },
];

export interface PipelineStageTransition {
  stage: PipelineStage;
  divisionId: AtlasDivisionId | 'CENTRAL_ORCHESTRATOR';
  completedAtUtc: string;
  outcome: 'PASSED' | 'ABSTAINED' | 'VETOED';
  detail: string;
}

export interface PipelineExecutionRun {
  runId: string;
  symbol: string;
  correlationId: string;
  currentStageIndex: number;
  halted: boolean;
  haltReason?: string;
  riskAuthorized: boolean;
  transitions: PipelineStageTransition[];
}

export interface DependencyAuditReport {
  valid: boolean;
  registeredDivisionsCount: number;
  violations: string[];
  riskGuardianExclusiveAuthVerified: boolean;
  executionAuthorityExclusiveVerified: boolean;
  noSilentLiveMutationVerified: boolean;
}

export interface SystemHealthReport {
  overallState: AtlasSystemHealthState;
  evaluatedAtUtc: string;
  liveTradingEnabled: false;
  reasons: string[];
  divisionStates: Record<AtlasDivisionId, AtlasSystemHealthState>;
}

export class AtlasCentralOrchestrator {
  private readonly registry = new Map<AtlasDivisionId, DivisionRegistration>(
    ATLAS_DIVISION_REGISTRY.map((d) => [d.divisionId, d])
  );

  getDivisionManifest(): DivisionRegistration[] {
    return [...this.registry.values()].sort((a, b) => a.order - b.order);
  }

  getDivision(id: AtlasDivisionId): DivisionRegistration | undefined {
    return this.registry.get(id);
  }

  validateArchitectureInvariants(): DependencyAuditReport {
    const violations: string[] = [];
    const divisions = this.getDivisionManifest();

    if (divisions.length !== 10) {
      violations.push(`Expected exactly 10 operational divisions, found ${divisions.length}`);
    }

    const authGranters = divisions.filter((d) => d.canGrantRiskAuthorization);
    const riskGuardianExclusiveAuthVerified =
      authGranters.length === 1 && authGranters[0].divisionId === '07_RISK_GUARDIAN';
    if (!riskGuardianExclusiveAuthVerified) {
      violations.push('Separation-of-duties breach: Only 07_RISK_GUARDIAN may grant risk authorization.');
    }

    const orderDispatchers = divisions.filter((d) => d.canDispatchBrokerOrders);
    const executionAuthorityExclusiveVerified =
      orderDispatchers.length === 1 && orderDispatchers[0].divisionId === '08_EXECUTION_INTELLIGENCE';
    if (!executionAuthorityExclusiveVerified) {
      violations.push('Separation-of-duties breach: Only 08_EXECUTION_INTELLIGENCE may dispatch orders.');
    }

    const execDiv = this.registry.get('08_EXECUTION_INTELLIGENCE');
    if (execDiv && !execDiv.allowedUpstreamDivisions.includes('07_RISK_GUARDIAN')) {
      violations.push('08_EXECUTION_INTELLIGENCE must depend on 07_RISK_GUARDIAN authorization.');
    }

    const noSilentLiveMutationVerified = divisions.every((d) => !d.canMutateLiveStrategy);
    if (!noSilentLiveMutationVerified) {
      violations.push('Governance breach: No division may silently mutate live strategies without approval.');
    }

    return {
      valid: violations.length === 0,
      registeredDivisionsCount: divisions.length,
      violations,
      riskGuardianExclusiveAuthVerified,
      executionAuthorityExclusiveVerified,
      noSilentLiveMutationVerified,
    };
  }

  createPipelineRun(params: {
    runId: string;
    symbol: string;
    correlationId: string;
  }): PipelineExecutionRun {
    return {
      runId: params.runId,
      symbol: params.symbol,
      correlationId: params.correlationId,
      currentStageIndex: -1,
      halted: false,
      riskAuthorized: false,
      transitions: [],
    };
  }

  /**
   * Enforces the strict 11-stage pipeline (OBSERVE -> ... -> LEARN).
   * Attempting to skip a stage (especially bypassing AUTHORIZE before EXECUTE) is blocked.
   */
  advancePipelineStage(
    run: PipelineExecutionRun,
    stage: PipelineStage,
    params: {
      divisionId: AtlasDivisionId;
      outcome: 'PASSED' | 'ABSTAINED' | 'VETOED';
      detail: string;
      atUtcIso: string;
    }
  ): { ok: boolean; run: PipelineExecutionRun; errorCode?: string; error?: string } {
    if (run.halted) {
      return {
        ok: false,
        run,
        errorCode: 'PIPELINE_ALREADY_HALTED',
        error: `Pipeline ${run.runId} halted (${run.haltReason ?? 'ABSTAIN_OR_VETO'}).`,
      };
    }

    const expectedNextStage = CANONICAL_PIPELINE_STAGES[run.currentStageIndex + 1];
    if (!expectedNextStage || stage !== expectedNextStage) {
      return {
        ok: false,
        run,
        errorCode: 'PIPELINE_STAGE_BYPASS_BLOCKED',
        error: `Stage bypass blocked in ${run.runId}: expected '${expectedNextStage ?? 'COMPLETE'}' before '${stage}'.`,
      };
    }

    if (stage === 'AUTHORIZE' && params.divisionId !== '07_RISK_GUARDIAN') {
      return {
        ok: false,
        run,
        errorCode: 'RISK_GUARDIAN_OWNERSHIP_VIOLATION',
        error: `AUTHORIZE stage can only be executed by 07_RISK_GUARDIAN (got ${params.divisionId}).`,
      };
    }

    if (stage === 'EXECUTE' && !run.riskAuthorized) {
      return {
        ok: false,
        run,
        errorCode: 'MISSING_RISK_AUTHORIZATION',
        error: `EXECUTE blocked in ${run.runId}: AUTHORIZE stage must pass before execution.`,
      };
    }

    const nextIndex = run.currentStageIndex + 1;
    const isHalted = params.outcome === 'ABSTAINED' || params.outcome === 'VETOED';
    const nextRun: PipelineExecutionRun = {
      ...run,
      currentStageIndex: nextIndex,
      halted: isHalted,
      haltReason: isHalted ? `${stage}: ${params.detail}` : undefined,
      riskAuthorized:
        stage === 'AUTHORIZE' && params.outcome === 'PASSED' ? true : run.riskAuthorized,
      transitions: [
        ...run.transitions,
        {
          stage,
          divisionId: params.divisionId,
          completedAtUtc: params.atUtcIso,
          outcome: params.outcome,
          detail: params.detail,
        },
      ],
    };

    return { ok: true, run: nextRun };
  }

  evaluateSystemHealth(inputs: {
    killSwitchState: 'ARMED' | 'TRIGGERED' | 'RECOVERING';
    unhealthyFeedsCount: number;
    totalFeedsCount: number;
    uncertainOrdersCount: number;
    deadLetterOutboxCount: number;
    auditChainValid: boolean;
    staleQuotesCount?: number;
    nowUtcIso?: string;
  }): SystemHealthReport {
    const nowUtc = inputs.nowUtcIso ?? new Date().toISOString();
    const reasons: string[] = [];

    let overallState: AtlasSystemHealthState = 'HEALTHY';
    if (!inputs.auditChainValid || inputs.deadLetterOutboxCount > 5) {
      overallState = 'FAILED';
      if (!inputs.auditChainValid) reasons.push('Audit cryptographic hash chain verification failed');
      if (inputs.deadLetterOutboxCount > 5) {
        reasons.push(`${inputs.deadLetterOutboxCount} outbox events in DEAD_LETTER state`);
      }
    } else if (inputs.killSwitchState === 'TRIGGERED') {
      overallState = 'HALTED';
      reasons.push('Kill Switch TRIGGERED — all automated & assisted execution halted');
    } else if (inputs.killSwitchState === 'RECOVERING') {
      overallState = 'RECOVERING';
      reasons.push('Kill Switch in RECOVERING reconciliation state');
    } else if (inputs.uncertainOrdersCount > 0 || (inputs.staleQuotesCount ?? 0) > 0) {
      overallState = 'DEGRADED';
      if (inputs.uncertainOrdersCount > 0) {
        reasons.push(`${inputs.uncertainOrdersCount} order(s) require drop-copy reconciliation`);
      }
      if ((inputs.staleQuotesCount ?? 0) > 0) {
        reasons.push(`${inputs.staleQuotesCount} market feed(s) flagged stale/quarantined`);
      }
    } else if (inputs.unhealthyFeedsCount > 0 || inputs.deadLetterOutboxCount > 0) {
      overallState = 'WARNING';
      if (inputs.unhealthyFeedsCount > 0) {
        reasons.push(`${inputs.unhealthyFeedsCount}/${inputs.totalFeedsCount} market feeds degraded`);
      }
      if (inputs.deadLetterOutboxCount > 0) {
        reasons.push(`${inputs.deadLetterOutboxCount} outbox event(s) dead-lettered`);
      }
    }

    if (reasons.length === 0) {
      reasons.push('All 10 divisions nominal; Risk Guardian active; live trading hard-locked');
    }

    const mktHealth: AtlasSystemHealthState =
      inputs.unhealthyFeedsCount >= Math.max(1, inputs.totalFeedsCount)
        ? 'FAILED'
        : inputs.unhealthyFeedsCount > 0
        ? 'DEGRADED'
        : 'HEALTHY';

    const execHealth: AtlasSystemHealthState =
      inputs.killSwitchState === 'TRIGGERED'
        ? 'HALTED'
        : inputs.killSwitchState === 'RECOVERING'
        ? 'RECOVERING'
        : inputs.uncertainOrdersCount > 0
        ? 'DEGRADED'
        : 'HEALTHY';

    const divisionStates: Record<AtlasDivisionId, AtlasSystemHealthState> = {
      '01_MARKET_INTELLIGENCE': mktHealth,
      '02_RESEARCH_DISCOVERY': 'HEALTHY',
      '03_RELATIONSHIP_INTELLIGENCE': mktHealth === 'FAILED' ? 'DEGRADED' : 'HEALTHY',
      '04_ANALYTICAL_INTELLIGENCE': mktHealth === 'FAILED' ? 'DEGRADED' : 'HEALTHY',
      '05_STRATEGY_INTELLIGENCE': 'HEALTHY',
      '06_DECISION_INTELLIGENCE': inputs.killSwitchState === 'TRIGGERED' ? 'HALTED' : 'HEALTHY',
      '07_RISK_GUARDIAN': inputs.auditChainValid ? 'HEALTHY' : 'WARNING',
      '08_EXECUTION_INTELLIGENCE': execHealth,
      '09_PORTFOLIO_INTELLIGENCE': inputs.auditChainValid ? 'HEALTHY' : 'FAILED',
      '10_LEARNING_EVOLUTION': 'HEALTHY',
    };

    return {
      overallState,
      evaluatedAtUtc: nowUtc,
      liveTradingEnabled: false,
      reasons,
      divisionStates,
    };
  }
}

export const defaultOrchestrator = new AtlasCentralOrchestrator();
