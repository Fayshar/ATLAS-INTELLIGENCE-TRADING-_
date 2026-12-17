import { describe, expect, it } from 'vitest';
import type { PaperRiskLimits, PortfolioRiskSnapshot } from './paperTradingEngine.ts';
import {
  classifyRiskFactorAndStressCorrelation,
  evaluateFrictionGate,
  evaluateRiskAuthorizationPipeline,
  mapSymbolToRiskFactor,
  revokeAuthorizationToken,
  verifyAndConsumeAuthorizationToken,
} from './riskAuthorization.ts';

const BASE_LIMITS: PaperRiskLimits = {
  singleTicketLimitUsd: 500_000,
  maxGrossLeverage: 5.0,
  var99LimitUsd: 75_000,
  dailyLossLimitUsd: 50_000,
  maxConcentrationPct: 35,
};

const HEALTHY_SNAPSHOT: PortfolioRiskSnapshot = {
  initialCapitalUsd: 1_000_000,
  cashBalanceUsd: 800_000,
  realizedPnlUsd: 0,
  unrealizedPnlUsd: 0,
  totalFeesUsd: 0,
  equityUsd: 1_000_000,
  grossNotionalUsd: 200_000,
  netNotionalUsd: 200_000,
  grossLeverage: 0.2,
  marginUsedUsd: 50_000,
  freeMarginUsd: 950_000,
  var99Usd: 12_000,
  expectedShortfall99Usd: 16_000,
  varUtilizationPct: 16,
  leverageUtilizationPct: 4,
  dailyPnlUsd: 1_500,
  dailyDrawdownPct: 0.2,
  dailyLossBreached: false,
  exposuresByClass: [],
};

describe('Risk Guardian Pre-Trade Validation Pipeline', () => {
  it('blocks correlated pair and factor-cluster stacking while permitting risk-reducing closes', () => {
    expect(mapSymbolToRiskFactor('BTC/USD', 'Crypto')).toBe('CRYPTO_BETA');
    expect(classifyRiskFactorAndStressCorrelation('BTC/USD', 'ETH/USD').stress).toBeGreaterThanOrEqual(0.9);

    // Existing BTC/USD LONG $220k; attempting ETH/USD LONG $220k exceeds 40% CRYPTO_BETA cluster & 25% pair overlap
    const correlatedReject = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'ETH/USD',
      assetClass: 'Crypto',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 80,
      price: 2750,
      stopPrice: 2650,
      executionMode: 'PAPER',
      portfolioSnapshot: {
        ...HEALTHY_SNAPSHOT,
        grossNotionalUsd: 220_000,
      },
      limits: BASE_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      openPositions: [
        { symbol: 'BTC/USD', marketValueUsd: 220_000, quantity: 3.1, category: 'Crypto' },
      ],
      maxFactorClusterPct: 40,
      maxPairwiseStressCorrelation: 0.72,
      maxCorrelatedPairExposurePct: 25,
    });

    expect(correlatedReject.authorized).toBe(false);
    expect(correlatedReject.failedStep).toBe('POSITION_AND_EXPOSURE_CHECK');
    expect(correlatedReject.reason).toContain('Correlated pair');

    // Diversified EUR/USD in USD_FX_FACTOR passes without breach
    const diversifiedPass = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 100_000,
      price: 1.08,
      stopPrice: 1.072,
      executionMode: 'PAPER',
      portfolioSnapshot: {
        ...HEALTHY_SNAPSHOT,
        grossNotionalUsd: 220_000,
      },
      limits: BASE_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      openPositions: [
        { symbol: 'BTC/USD', marketValueUsd: 220_000, quantity: 3.1, category: 'Crypto' },
      ],
      maxFactorClusterPct: 40,
      maxPairwiseStressCorrelation: 0.72,
      maxCorrelatedPairExposurePct: 25,
    });

    expect(diversifiedPass.authorized).toBe(true);
    expect(diversifiedPass.grantState).toBe('GRANTED');
  });

  it('enforces Fractional Kelly equity-at-risk sizing caps and max drawdown triggers', () => {
    // Stop distance risk = (100 - 80) * 1000 = $20,000 = 2.0% of $1M equity > 1.5% Fractional Kelly ceiling
    const kellyCapReject = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'NVDA',
      assetClass: 'Equities',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 1000,
      price: 100,
      stopPrice: 80,
      executionMode: 'PAPER',
      portfolioSnapshot: HEALTHY_SNAPSHOT,
      limits: BASE_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      maxRiskPerTradePct: 1.5,
      calibratedWinRate: 0.6,
      calibratedPayoffR: 2.0,
    });

    expect(kellyCapReject.authorized).toBe(false);
    expect(kellyCapReject.failedStep).toBe('POSITION_SIZE_AND_STOP_VALIDATION');

    // Max drawdown trigger >= 3.0% blocks new risk-increasing entry even if dailyLossBreached is still false
    const maxDdReject = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 50_000,
      price: 1.08,
      stopPrice: 1.072,
      executionMode: 'PAPER',
      portfolioSnapshot: HEALTHY_SNAPSHOT,
      limits: BASE_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      currentDrawdownPct: 3.2,
      maxDrawdownPct: 3.0,
    });

    expect(maxDdReject.authorized).toBe(false);
    expect(maxDdReject.failedStep).toBe('DAILY_LOSS_AND_DRAWDOWN_LIMITS');
    expect(maxDdReject.reason).toContain('Max drawdown trigger hit');

    // Risk-reducing close still passes even during max drawdown halt!
    const riskReducingClose = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      side: 'SELL',
      orderType: 'MARKET',
      quantity: 50_000,
      price: 1.08,
      executionMode: 'PAPER',
      isRiskReducingClose: true,
      portfolioSnapshot: HEALTHY_SNAPSHOT,
      limits: BASE_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 50_000,
      currentDrawdownPct: 3.2,
      maxDrawdownPct: 3.0,
    });

    expect(riskReducingClose.authorized).toBe(true);
  });

  it('verifies friction gate cR <= 0.10, token revocation, and single-use consumption', () => {
    const frictionFail = evaluateFrictionGate({
      spreadUsd: 60,
      slippageUsd: 40,
      commissionUsd: 25,
      stopRiskUsd: 1000,
      timeframe: '1H',
      executionMode: 'PAPER',
    });
    expect(frictionFail.passed).toBe(false);
    expect(frictionFail.costRatio).toBe(0.125);

    const decision = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'XAU/USD',
      assetClass: 'Commodities',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 10,
      price: 2650,
      stopPrice: 2610,
      timeframe: '1H',
      executionMode: 'PAPER',
      portfolioSnapshot: HEALTHY_SNAPSHOT,
      limits: BASE_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
    });
    expect(decision.authorized).toBe(true);
    const token = decision.authorization!;
    expect(revokeAuthorizationToken(token, 'Operator kill-switch drill')).toBe(true);

    const postRevoke = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'XAU/USD',
      side: 'BUY',
      quantity: 10,
    });
    expect(postRevoke.valid).toBe(false);
    expect(postRevoke.reason).toContain('REVOKED');
  });

  it('rejects actorId mismatch, >2% price drift, and active kill-switch without consuming token', () => {
    const decision = evaluateRiskAuthorizationPipeline({
      actorId: 'usr-owner-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'XAU/USD',
      assetClass: 'Commodities',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 5,
      price: 2650,
      stopPrice: 2620,
      timeframe: '1H',
      executionMode: 'PAPER',
      portfolioSnapshot: HEALTHY_SNAPSHOT,
      limits: BASE_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
    });
    expect(decision.authorized).toBe(true);
    const token = decision.authorization!;

    const wrongActor = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'XAU/USD',
      side: 'BUY',
      quantity: 5,
      actorId: 'usr-attacker',
      price: 2650,
    });
    expect(wrongActor.valid).toBe(false);
    expect(wrongActor.reason).toContain('Actor mismatch');
    expect(token.consumed).toBe(false);

    const driftedPrice = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'XAU/USD',
      side: 'BUY',
      quantity: 5,
      actorId: 'usr-owner-1',
      price: 2800,
    });
    expect(driftedPrice.valid).toBe(false);
    expect(driftedPrice.reason).toContain('drifted');
    expect(token.consumed).toBe(false);

    const killActive = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'XAU/USD',
      side: 'BUY',
      quantity: 5,
      actorId: 'usr-owner-1',
      price: 2650,
      killSwitchActive: true,
    });
    expect(killActive.valid).toBe(false);
    expect(killActive.reason).toContain('KILL_SWITCH_ACTIVE');
    expect(token.consumed).toBe(false);

    const ok = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'XAU/USD',
      side: 'BUY',
      quantity: 5,
      actorId: 'usr-owner-1',
      price: 2660,
      killSwitchActive: false,
    });
    expect(ok.valid).toBe(true);
    expect(token.consumed).toBe(true);
  });
});
