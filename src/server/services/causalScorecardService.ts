// Server Application Layer — Live Post-Trade Causal Attribution & Decision Scorecard Service
// Read-only aggregation over real durable fills, Risk Guardian rejections, MCDE snapshots, and market assets.

import {
  buildCausalDecisionScorecardDomain,
  type CausalDecisionScorecard,
} from '../../domain/causalDecisionScorecard.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { buildQuantEvidenceForPhase3 } from './productionService.ts';

export function buildCausalDecisionScorecard(runtime: AtlasRuntime): CausalDecisionScorecard {
  const { snapshot } = runtime.syncPaperRiskToSystemState();
  const quantEvidence = buildQuantEvidenceForPhase3(runtime);

  const mcdeSnapshots = Object.values(runtime.mcdeSnapshotsBySymbol).map((s) => ({
    symbol: s.symbol,
    directionalState: s.directionalState,
    netPressure: s.netPressure,
    compositeConfidence: s.compositeConfidence,
    smcBias: s.purePriceActionBridge.smcStructuralBias,
    exhaustionVetoActive: s.riskGuardianEnvelope.exhaustionVetoActive,
    dataIntegrityPassed: s.riskGuardianEnvelope.dataIntegrityPassed,
  }));

  const assets = runtime.marketInfraState.assets.map((a) => ({
    symbol: a.symbol,
    category: a.category,
    price: a.price,
    change24hPct: a.change24h,
  }));

  return buildCausalDecisionScorecardDomain({
    fills: runtime.paperTradingState.fills,
    rejections: runtime.riskRejectionHistory,
    assets,
    mcdeSnapshots,
    assetClassExposures: snapshot.exposuresByClass,
    quantEvidence,
  });
}
