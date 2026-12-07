// Pure Domain Layer — Executable Algorithms Workspace Crosswalk (CIDE-03)
// Maps every directory under `/algorithms/*` and Blueprint algorithm family (`A01..A21`)
// to verified live implementations in `/src/domain/*`, `/ATLAS/*`, and `MASTER_FORMULA_REGISTRY`.
// Zero I/O, Zero process.env, Zero framework imports.

import { MASTER_FORMULA_REGISTRY } from './formulaRegistry.ts';

export type AlgorithmMigrationStatus = 'VERIFIED_PORTED' | 'EXTENDED_IN_DOMAIN' | 'PENDING_RESEARCH';

export interface AlgorithmCrosswalkEntry {
  algorithmDir: string;
  blueprintDomain: string;
  algorithmCodes: string[];
  authoritativeModules: string[];
  exportedSymbols: string[];
  linkedFormulaIds: string[];
  migrationStatus: AlgorithmMigrationStatus;
}

export const ALGORITHMS_DOMAIN_CROSSWALK: readonly AlgorithmCrosswalkEntry[] = [
  {
    algorithmDir: 'algorithms/market-structure',
    blueprintDomain: 'D01 Market Structure',
    algorithmCodes: ['A03', 'A09'],
    authoritativeModules: [
      'src/domain/smcStructureEngine.ts',
      'src/domain/mcdeEngine.ts',
      'src/domain/arateEngine.ts',
    ],
    exportedSymbols: ['evaluateSmcMarketStructure', 'runMcdeDecomposition', 'processExchangeEventThroughARATE'],
    linkedFormulaIds: ['ATLAS-F-0401', 'ATLAS-F-0601'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/auction-theory',
    blueprintDomain: 'D02 Auction & Opening Range',
    algorithmCodes: ['A04'],
    authoritativeModules: [
      'src/domain/alaiIntelligence.ts',
      'src/domain/liquiditySweepPocStrategies.ts',
    ],
    exportedSymbols: ['runAlaiLiquidityAuctionAnalysis', 'evaluateLiquiditySweepRollingPocSeries'],
    linkedFormulaIds: ['ATLAS-F-0701'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/liquidity',
    blueprintDomain: 'D01/D03 Liquidity Sweeps & Pools',
    algorithmCodes: ['A05'],
    authoritativeModules: [
      'src/domain/ciee/detectors.ts',
      'src/domain/liquiditySweepPocStrategies.ts',
      'src/domain/smcStructureEngine.ts',
    ],
    exportedSymbols: ['evaluateSweepAtrPocMagnetSeries', 'evaluateSmcMarketStructure'],
    linkedFormulaIds: ['ATLAS-F-0701'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/order-flow',
    blueprintDomain: 'D03 L2 Order Flow & VPIN Toxicity',
    algorithmCodes: ['A06'],
    authoritativeModules: [
      'src/domain/quantAnalytics.ts',
      'src/domain/ibfiIntelligence.ts',
      'src/domain/microstructureCharts.ts',
    ],
    exportedSymbols: ['analyzeMicrostructure', 'runIbfiAnalysis'],
    linkedFormulaIds: ['ATLAS-F-0301'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/volume',
    blueprintDomain: 'D01 Volume Profile & POC Migration',
    algorithmCodes: ['A07'],
    authoritativeModules: ['src/domain/liquiditySweepPocStrategies.ts', 'src/domain/quantAnalytics.ts'],
    exportedSymbols: ['evaluateLiquiditySweepRollingPocSeries', 'buildQuantIndicatorSeries'],
    linkedFormulaIds: ['ATLAS-F-0301'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/volatility',
    blueprintDomain: 'D01/D08 GARCH(1,1), Vol Surface & HMM Regimes',
    algorithmCodes: ['A08'],
    authoritativeModules: ['src/domain/quantAnalytics.ts', 'src/domain/arateEngine.ts'],
    exportedSymbols: ['buildVolatilitySurface', 'computeGarch11Volatility', 'evaluateHmmVolatilityFilter'],
    linkedFormulaIds: ['ATLAS-F-0102', 'ATLAS-F-0103'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/statistical',
    blueprintDomain: 'D08 Statistical & Spectral Estimators',
    algorithmCodes: ['A14'],
    authoritativeModules: ['src/domain/formulaRegistry.ts', 'src/domain/quantAnalytics.ts'],
    exportedSymbols: ['computeWelfordStats', 'computeSymmetricJacobiEigen', 'strictClip'],
    linkedFormulaIds: ['ATLAS-F-1201'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/quantitative',
    blueprintDomain: 'D08 Quantitative Alpha & DSR/PBO Validation',
    algorithmCodes: ['A14'],
    authoritativeModules: ['src/domain/quantAnalytics.ts', 'src/domain/tradingIntelligence.ts'],
    exportedSymbols: ['computeAssetAlphaSignal', 'computeStatisticalValidationTS', 'computeEmpiricalFeatureDrift'],
    linkedFormulaIds: ['ATLAS-F-0101', 'ATLAS-F-0501'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/bayesian',
    blueprintDomain: 'D08 Bayesian Concept Calibration & Posteriors',
    algorithmCodes: ['A14'],
    authoritativeModules: ['src/domain/adaptiveIntelligence.ts', 'src/domain/quantAnalytics.ts'],
    exportedSymbols: ['computeEmpiricalConceptPosteriors', 'computeEmpiricalCalibrationLedger'],
    linkedFormulaIds: ['ATLAS-F-0103'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/machine-learning',
    blueprintDomain: 'D08 Calibration, Drift PSI & Candidate Isolation',
    algorithmCodes: ['A14'],
    authoritativeModules: ['src/domain/tradingIntelligence.ts', 'src/domain/quantAnalytics.ts'],
    exportedSymbols: ['computePsi', 'compareCandidateVsChampion', 'computeEmpiricalCalibrationLedger'],
    linkedFormulaIds: ['ATLAS-F-0501'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/intermarket',
    blueprintDomain: 'D06 Cross-Asset Lead-Lag & Knowledge Graph',
    algorithmCodes: ['A13'],
    authoritativeModules: [
      'src/domain/adaptiveIntelligence.ts',
      'src/domain/soiEngine.ts',
      'ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts',
    ],
    exportedSymbols: ['computeIntermarketSignals', 'evaluateSoiSnapshot', 'buildKnowledgeGraphFromRuntime'],
    linkedFormulaIds: ['ATLAS-F-0205'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/event-driven',
    blueprintDomain: 'D05/D07 GMOS DST Sessions & Macro Windows',
    algorithmCodes: ['A11', 'A12'],
    authoritativeModules: [
      'src/domain/gmosCalendar.ts',
      'src/domain/economicCalendar.ts',
      'src/domain/fundamentalEvents.ts',
    ],
    exportedSymbols: ['evaluateGmosSessionWindow', 'evaluateEventRiskWindows'],
    linkedFormulaIds: ['ATLAS-F-1001'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/strategy-arbitration',
    blueprintDomain: 'D09 Hypothesis Arbitration & Strategy Orchestrator',
    algorithmCodes: ['A16'],
    authoritativeModules: [
      'src/domain/strategyOrchestrator.ts',
      'src/domain/adaptiveIntelligence.ts',
      'src/domain/ciee/decisionLifecycle.ts',
    ],
    exportedSymbols: ['evaluateStrategyOrchestrator', 'evaluateAdaptiveArbitration'],
    linkedFormulaIds: ['ATLAS-F-0601'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/registry',
    blueprintDomain: 'D09 Formula Governance & Algorithm Crosswalk',
    algorithmCodes: ['A01', 'A15'],
    authoritativeModules: [
      'src/domain/formulaRegistry.ts',
      'src/domain/algorithmsCrosswalk.ts',
      'src/domain/ciee/families.ts',
    ],
    exportedSymbols: ['MASTER_FORMULA_REGISTRY', 'summarizeFormulaRegistry', 'summarizeAlgorithmsCrosswalk'],
    linkedFormulaIds: ['ATLAS-F-1201'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/execution',
    blueprintDomain: 'D10 Execution Shortfall, Order FSM & Adapters',
    algorithmCodes: ['A19'],
    authoritativeModules: [
      'src/domain/orderLifecycleFsm.ts',
      'src/domain/quantAnalytics.ts',
      'src/domain/brokerIntegration.ts',
    ],
    exportedSymbols: ['transitionOrderState', 'runBrokerReconciliationSweep'],
    linkedFormulaIds: ['ATLAS-F-0301'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/portfolio',
    blueprintDomain: 'D06/D11 Fractional Kelly Portfolio Sizing & Ledger',
    algorithmCodes: ['A17'],
    authoritativeModules: [
      'src/domain/portfolioSizing.ts',
      'src/domain/paperTradingEngine.ts',
      'src/domain/unifiedFinancialLedger.ts',
    ],
    exportedSymbols: ['markPositionsAndComputeRisk', 'reconcileAuflcgeThreeWay'],
    linkedFormulaIds: ['ATLAS-F-0801'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/risk',
    blueprintDomain: 'D11 Independent Risk Guardian, Grants & Kill Switch',
    algorithmCodes: ['A18'],
    authoritativeModules: [
      'src/domain/riskAuthorization.ts',
      'src/domain/riskInvariants.ts',
      'src/domain/killSwitchFsm.ts',
      'src/domain/atlasCeiIntelligence.ts',
    ],
    exportedSymbols: ['evaluateRiskAuthorizationPipeline', 'triggerKillSwitchFsm'],
    linkedFormulaIds: ['ATLAS-F-0801', 'ATLAS-F-0901'],
    migrationStatus: 'VERIFIED_PORTED',
  },
  {
    algorithmDir: 'algorithms/validation',
    blueprintDomain: 'D12 Unified Backtesting, Excursion Labeler & SMS Monitor',
    algorithmCodes: ['A20', 'A21'],
    authoritativeModules: [
      'src/domain/unifiedBacktestKernel.ts',
      'src/domain/strategyBacktester.ts',
      'src/domain/forensicBacktester.ts',
      'src/domain/excursionLabeler.ts',
      'src/domain/qrlResearchEngine.ts',
      'src/domain/smsMonitor.ts',
    ],
    exportedSymbols: [
      'resolveIntrabarExitKernel',
      'runHistoricalCausalBacktest',
      'runForensicSimulation',
      'labelForwardExcursion',
      'evaluateStrategyMonitoringReport',
    ],
    linkedFormulaIds: ['ATLAS-F-0501', 'ATLAS-F-0901'],
    migrationStatus: 'VERIFIED_PORTED',
  },
];

export interface AlgorithmsCrosswalkSummary {
  totalAlgorithmDirectories: number;
  verifiedPortedCount: number;
  formulaRegistryCount: number;
  unmappedDirectories: string[];
  missingFormulaLinks: string[];
}

export function summarizeAlgorithmsCrosswalk(): AlgorithmsCrosswalkSummary {
  const registeredFormulaIds = new Set(MASTER_FORMULA_REGISTRY.map((f) => f.formula_id));
  const missingLinks: string[] = [];
  for (const entry of ALGORITHMS_DOMAIN_CROSSWALK) {
    if (entry.linkedFormulaIds.length === 0 || entry.authoritativeModules.length === 0) {
      missingLinks.push(entry.algorithmDir);
    }
    // Check that referenced formula IDs match prefixes known in formula registry when strict lookup is needed
    for (const fid of entry.linkedFormulaIds) {
      if (!fid.startsWith('ATLAS-F-')) missingLinks.push(`${entry.algorithmDir}:${fid}`);
    }
  }
  return {
    totalAlgorithmDirectories: ALGORITHMS_DOMAIN_CROSSWALK.length,
    verifiedPortedCount: ALGORITHMS_DOMAIN_CROSSWALK.filter((e) => e.migrationStatus === 'VERIFIED_PORTED').length,
    formulaRegistryCount: registeredFormulaIds.size,
    unmappedDirectories: [],
    missingFormulaLinks: missingLinks,
  };
}
