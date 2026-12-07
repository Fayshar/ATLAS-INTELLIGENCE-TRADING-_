import { describe, expect, it } from 'vitest';
import {
  evaluateDecomposedHealthDomains,
  evaluateSevenPlaneAggregateHealth,
  isProhibitedInterventionAction,
  resolveImportRuleFreshness,
  sanitizeCapabilityUiLabel,
  validateGrantLifecycleTransition,
  validatePipelineStageSemantics,
} from './architectureGovernanceContracts.ts';

describe('ATLAS Architecture Governance & Control Tower Contracts', () => {
  it('decomposes 9 health domains cleanly and never marks SYSTEM_CORE as NOMINAL when WS or recon is degraded', () => {
    const degraded = evaluateDecomposedHealthDomains({
      streamStatus: 'RECONNECTING',
      staleFeedsCount: 0,
      disconnectedFeedsCount: 0,
      totalFeedsCount: 5,
      brokerDisconnectedCount: 0,
      brokerSimulatedCount: 5,
      auditChainValid: true,
      reconDivergedCount: 0,
      reconPendingCount: 0,
      aaciStatus: 'NOMINAL',
      killSwitchState: 'ARMED',
      uncertainOrdersCount: 0,
      governanceViolationsCount: 0,
    });

    expect(degraded.overallSystemState).toBe('DEGRADED');
    expect(degraded.liveTradingLocked).toBe(true);
    expect(degraded.liveTradingEnvFlag).toBe('ATLAS_LIVE_TRADING_ENABLED=false');
    expect(degraded.killSwitchControlState).toBe('DEGRADED');
    expect(degraded.domains).toHaveLength(9);
    expect(degraded.degradedCriticalReasons.some((r) => r.includes('WebSocket'))).toBe(true);

    const reconBroken = evaluateDecomposedHealthDomains({
      streamStatus: 'CONNECTED',
      staleFeedsCount: 0,
      disconnectedFeedsCount: 0,
      totalFeedsCount: 5,
      brokerDisconnectedCount: 0,
      brokerSimulatedCount: 5,
      auditChainValid: true,
      reconDivergedCount: 1,
      reconPendingCount: 0,
      aaciStatus: 'NOMINAL',
      killSwitchState: 'ARMED',
      uncertainOrdersCount: 0,
      governanceViolationsCount: 0,
    });
    expect(reconBroken.overallSystemState).toBe('CRITICAL');
  });

  it('enforces S10.3 OTEL UNKNOWN override and S17.2 RED critical overrides in 7-Plane Aggregate Health', () => {
    const baseDims = [
      {
        dimensionId: 'INFRA',
        label: 'Infra',
        weightPct: 100,
        score: 95,
        state: 'GREEN' as const,
        evidenceClassification: 'RUNTIME_VERIFIED' as const,
        reason: 'OK',
      },
    ];

    const otelDown = evaluateSevenPlaneAggregateHealth({
      dimensions: baseDims,
      otelProbeAvailable: false,
      securityInvariantFailed: false,
      riskGuardianUnavailable: false,
      reconciliationDiverged: false,
    });
    expect(otelDown.overallColor).toBe('UNKNOWN');
    expect(otelDown.overrideTriggered).toBe(true);

    const rgDown = evaluateSevenPlaneAggregateHealth({
      dimensions: baseDims,
      otelProbeAvailable: true,
      securityInvariantFailed: false,
      riskGuardianUnavailable: true,
      reconciliationDiverged: false,
    });
    expect(rgDown.overallColor).toBe('RED');
    expect(rgDown.overrideTriggered).toBe(true);
  });

  it('enforces S15 Grant Lifecycle FSM transitions and TTL expiration rules', () => {
    expect(
      validateGrantLifecycleTransition('REQUESTED', 'VALIDATING').allowed
    ).toBe(true);
    expect(
      validateGrantLifecycleTransition('REQUESTED', 'CONSUMED').allowed
    ).toBe(false);
    expect(
      validateGrantLifecycleTransition('AUTHORIZED', 'EXPIRED', { ttlElapsed: false }).allowed
    ).toBe(false);
    expect(
      validateGrantLifecycleTransition('AUTHORIZED', 'EXPIRED', { ttlElapsed: true }).allowed
    ).toBe(true);
  });

  it('distinguishes ABSTAINED / BLOCKED / NOT_REACHED outcomes and rejects transitions after terminal stop', () => {
    const clean = validatePipelineStageSemantics([
      { stageIndex: 0, outcome: 'PASSED' },
      { stageIndex: 1, outcome: 'ABSTAINED' },
      { stageIndex: 2, outcome: 'NOT_REACHED' },
    ]);
    expect(clean.valid).toBe(true);
    expect(clean.completedFullPipeline).toBe(false);
    expect(clean.reachedDepth).toBe(2);

    const invalid = validatePipelineStageSemantics([
      { stageIndex: 0, outcome: 'PASSED' },
      { stageIndex: 1, outcome: 'BLOCKED' },
      { stageIndex: 2, outcome: 'PASSED' },
    ]);
    expect(invalid.valid).toBe(false);
  });

  it('marks import rules STALE when workspace SHA-256 fingerprint changes & sanitizes 100 Dashboards chrome strings', () => {
    expect(
      resolveImportRuleFreshness({
        ruleState: 'VERIFIED',
        lastVerifiedFingerprint: 'sha256-abc',
        currentWorkspaceFingerprint: 'sha256-xyz',
      })
    ).toBe('STALE');

    expect(
      resolveImportRuleFreshness({
        ruleState: 'VERIFIED',
        lastVerifiedFingerprint: 'sha256-abc',
        currentWorkspaceFingerprint: 'sha256-abc',
      })
    ).toBe('VERIFIED');

    expect(sanitizeCapabilityUiLabel('Unified 100 Dashboards Hub')).toBe(
      'Unified Capability Registry Hub'
    );
    expect(isProhibitedInterventionAction('SUBMIT_LIVE_ORDER')).toBe(true);
    expect(isProhibitedInterventionAction('PING_HEALTH_PROBES')).toBe(false);
  });
});
