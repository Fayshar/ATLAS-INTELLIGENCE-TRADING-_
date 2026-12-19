import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AaciNaturalLanguageBar } from './AaciNaturalLanguageBar';
import {
  createInitialAdaptiveLearningMemory,
  type SelfInterrogationCycleRecord,
} from '../../domain/autonomousInterrogationEngine';
import type { SelfInterrogationClientProjection } from '../../hooks/useMccTelemetry';

describe('AaciNaturalLanguageBar Autonomous Self-Interrogation Engine', () => {
  it('replaces Quick Intents with the Autonomous Self-Interrogation & Problem-Solving Engine panel', () => {
    const sampleCycle: SelfInterrogationCycleRecord = {
      cycleId: 'ICYL-TEST-1',
      executedAtUtc: '2026-12-18T12:00:00.000Z',
      executedAtEat: '2026-12-18T15:00:00.000+03:00',
      symbol: 'BTC/USD',
      timeframe: '15M',
      probesEvaluated: 1,
      threatsIdentified: 1,
      opportunitiesIdentified: 0,
      autoResolvedCount: 1,
      verifiedImprovedCount: 1,
      escalationsRaisedCount: 0,
      overallConfidencePct: 91,
      ownerSummaryHeadline:
        'ATLAS internally identified & resolved 1 issue(s) (1 verified improved); zero owner action required.',
      invariantsVerified: {
        liveTradingHardLocked: true,
        noSelfPromotion: true,
        noSafetyLockRemoval: true,
        riskGuardianIndependent: true,
      },
      findings: [
        {
          probeId: 'PRB-BRK-1',
          category: 'BROKER_RECONCILIATION',
          internalQuestion: 'Are all execution adapters and order lifecycles reconciled without drift?',
          findingType: 'ANOMALY',
          severity: 'MEDIUM',
          evidence: ['OpenDrift=1'],
          confidencePct: 94,
          decisionSummary: 'Trigger immediate bounded drop-copy reconciliation.',
          executedAction: 'RECONCILE_BROKER_DRIFT',
          resolutionStatus: 'VERIFIED_IMPROVED',
          beforeMetric: 'Drift+Unknown=1',
          afterMetric: 'Drift+Unknown=0',
          verificationSummary: 'Drop-copy sweep reduced anomalies from 1 to 0.',
          requiresOwnerIntervention: false,
          escalationId: null,
          learningLesson: 'RECONCILE_BROKER_DRIFT improved broker reconciliation.',
        },
      ],
    };

    const projection: SelfInterrogationClientProjection = {
      latestCycle: sampleCycle,
      recentCycles: [sampleCycle],
      pendingEscalations: [],
      resolvedEscalations: [],
      learningMemory: {
        ...createInitialAdaptiveLearningMemory('2026-12-18T12:00:00.000Z'),
        totalCycles: 4,
        totalAutoResolutions: 3,
        totalVerifiedImprovements: 2,
      },
      lastCycleAtUtc: '2026-12-18T12:00:00.000Z',
      lastVerificationSummary: sampleCycle.ownerSummaryHeadline,
      hardLockInvariants: {
        liveTradingEnabled: false,
        liveTradingLockBadge: 'ATLAS_LIVE_TRADING_ENABLED=false (HARD-LOCKED)',
        noSelfPromotion: true,
        noSafetyLockRemoval: true,
        riskGuardianIndependent: true,
        interventionPolicy: 'CASH_TRANSACTIONS_ONLY',
      },
    };

    const html = renderToStaticMarkup(
      <AaciNaturalLanguageBar
        isAuthenticated={true}
        onOpenAuth={vi.fn()}
        onSubmitQuery={vi.fn().mockResolvedValue(null)}
        onApproveCommand={vi.fn().mockResolvedValue(undefined)}
        onRejectCommand={vi.fn().mockResolvedValue(undefined)}
        onSubmitFeedback={vi.fn().mockResolvedValue(undefined)}
        busy={false}
        lastResponse={null}
        selfInterrogation={projection}
        interrogationBusy={false}
        onRunInterrogationCycle={vi.fn().mockResolvedValue(null)}
        onResolveEscalation={vi.fn().mockResolvedValue(undefined)}
      />
    );

    expect(html).toContain('Autonomous Self-Interrogation &amp; Problem-Solving Engine');
    expect(html).toContain('ATLAS_LIVE_TRADING_ENABLED=false');
    expect(html).toContain('VERIFIED_IMPROVED');
    expect(html).toContain('RECONCILE_BROKER_DRIFT');
    expect(html).not.toContain('Quick Intents');
    expect(html).not.toContain('Why is ATLAS not trading right now?');
  });
});
