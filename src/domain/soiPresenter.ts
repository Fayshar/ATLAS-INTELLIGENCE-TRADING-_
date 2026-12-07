// Pure Domain Layer — Thin SOI Command Centre Presenter (Zero Analytics Logic)
// Strictly translates SOIOutputContract into formatted UI view-model strings.

import type { SoiCommandCentreViewModel, SoiOutputContract } from './soiContracts.ts';

function formatCountdown(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${p2(hrs)}:${p2(mins)}:${p2(rem)}` : `${p2(mins)}:${p2(rem)}`;
}

function fmtOffset(offsetMin: number): string {
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m > 0 ? `UTC${sign}${h}:${String(m).padStart(2, '0')}` : `UTC${sign}${h}`;
}

export function buildSoiCommandCentreViewModel(soi: SoiOutputContract): SoiCommandCentreViewModel {
  const or = soi.openingRange;
  const smc = soi.smcStructure;
  const topBreak = smc.twoCloseBreakouts[0];

  return {
    symbol: soi.symbol,
    timeframe: soi.timeframe,
    convention: soi.sessionCalendar.convention,
    executionPermission: soi.executionPermission,
    liveTradingEnabled: false,
    primarySession: soi.sessionStateMachine.primarySession,
    fsmState: soi.sessionStateMachine.state,
    fsmReason: soi.sessionStateMachine.reasonDetail,
    nextTransitionLabel: soi.sessionStateMachine.nextTransitionLabel,
    countdownDisplay: formatCountdown(soi.sessionStateMachine.countdownSeconds),
    hypothesis: soi.hypothesis,
    confidencePct: Math.round(soi.confidence * 100),
    uncertaintyPct: Math.round(soi.uncertainty * 100),
    clocks: soi.sessionCalendar.worldClocks.map((c) => ({
      id: c.sessionId,
      label: c.label,
      timeZone: c.timeZone,
      hhmmss: c.localHHMMSS,
      offsetLabel: fmtOffset(c.utcOffsetMinutes),
      dstBadge: c.isDstActive ? 'DST' : 'STD',
      status: c.status,
    })),
    openingRangeSummary: {
      statusLabel: or.isComplete ? `COMPLETE (${or.durationMinutes}m)` : `BUILDING (${or.barsInOr}/${or.expectedOrBars} bars)`,
      openingPriceText: or.openingPrice !== null ? String(or.openingPrice) : 'N/A',
      rangeLowHighText:
        or.orLow !== null && or.orHigh !== null ? `${or.orLow} – ${or.orHigh}` : 'N/A',
      rangeSizeText:
        or.orSize !== null && or.orSizePct !== null ? `${or.orSize} (${or.orSizePct}%)` : 'N/A',
      expansionText: or.postOrExpansionRatio !== null ? `${or.postOrExpansionRatio}x OR` : '0.00x OR',
      breakoutStatus: or.breakoutStatus,
    },
    liquiditySummary: {
      spreadText: `${soi.liquidity.currentSpreadBps} bps (${soi.liquidity.spreadRatio}x med · z=${soi.liquidity.spreadZScore})`,
      spreadAnomaly: soi.liquidity.abnormalSpreadSpike,
      bookDepthStatus: soi.liquidity.bookDepthAvailable
        ? `L2 Imb ${(Number(soi.liquidity.orderBookImbalance ?? 0) * 100).toFixed(1)}%`
        : 'Book Depth Unavailable',
      tickVolumeText: `Rel TickVol ${soi.liquidity.relativeTickVolume}x (${soi.liquidity.centralizedVolumeAvailable ? 'Centralized' : 'Tick Proxy'})`,
    },
    smcSummary: {
      structuralBias: smc.structuralBias,
      higherTimeframeBias: smc.higherTimeframeBias,
      protectedLowText: smc.protectedLow
        ? `${smc.protectedLow.price}${smc.protectedLow.broken ? ' (BROKEN)' : ''}`
        : 'None',
      protectedHighText: smc.protectedHigh
        ? `${smc.protectedHigh.price}${smc.protectedHigh.broken ? ' (BROKEN)' : ''}`
        : 'None',
      invalidationText: smc.activeInvalidationPrice !== null ? String(smc.activeInvalidationPrice) : 'HOLD WAIT',
      twoCloseHeadline: topBreak ? `${topBreak.levelLabel}: ${topBreak.status}` : 'NO_BREAKOUT_ATTEMPT',
      qualifiedObsCount: smc.qualifiedFiveBoxObs.filter((o) => o.checklist.qualified).length,
      poolsCount: smc.liquidityPools.length,
    },
    dataQualityHealthy: soi.dataQuality.isHealthy,
    dataQualityLabel: soi.dataQuality.isHealthy
      ? `HEALTHY (${Math.round(soi.dataQuality.completenessRatio * 100)}% complete · drift ${soi.dataQuality.clockDriftSeconds}s)`
      : `DEGRADED (${soi.dataQuality.warnings.join(', ')})`,
    significantRelationsCount: soi.sessionRelations.filter((r) => r.statisticallySignificant).length,
    invalidationConditions: soi.invalidationConditions,
    idempotencyKey: soi.idempotencyKey,
  };
}
