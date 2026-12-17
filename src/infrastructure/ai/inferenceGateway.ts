import type { AaciSupervisorBriefing, AaciSupervisorHealthSummary } from '../../domain/intelligenceEngines/aaci/aaciOutputs.ts';
import { assertAaciAdvisoryPosture } from '../../domain/intelligenceEngines/aaci/aaciInvariants.ts';
import { runVerifiedGeminiSynthesis } from './aiProviderService.ts';

export async function generateAaciSupervisoryBriefing(params: {
  summary: AaciSupervisorHealthSummary;
  recentAuditActions?: string[];
  forceDeterministic?: boolean;
}): Promise<AaciSupervisorBriefing> {
  const { summary } = params;
  const auditTail = (params.recentAuditActions ?? []).slice(0, 6).join(' | ');

  if (params.forceDeterministic) {
    return {
      briefingId: summary.reportId,
      capturedAtUtc: summary.capturedAtUtc,
      capturedAtEat: summary.capturedAtEat,
      postureScore: summary.postureScore,
      overallStatus: summary.overallStatus,
      headline: `ATLAS Supervisor ${summary.overallStatus} (${summary.postureScore}/100)`,
      narrative: summary.deterministicBriefing,
      provider: 'atlas-deterministic-fallback',
      modelUsed: 'quant-deterministic-supervisor',
      executionStatus: 'DETERMINISTIC_FALLBACK',
      isFallback: true,
      fallbackReason: 'CADENCE_THROTTLED_OR_LOCAL_SWEEP',
      latencyMs: 0.2,
      anomalies: summary.anomalies,
      planes: summary.planes,
      advisoryOnly: true,
      riskMutationProhibited: true,
    };
  }

  const userPrompt = [
    `Snapshot ID: ${summary.reportId}`,
    `Posture Score: ${summary.postureScore}/100 (${summary.overallStatus})`,
    'Telemetry Facts:',
    summary.telemetryDigest,
    auditTail ? `Recent System Audit Actions: ${auditTail}` : '',
    'Provide a crisp 2-3 sentence operational monitoring summary of everything running in ATLAS, flagging any anomalies or autonomous execution highlights strictly from the Telemetry Facts above.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const synth = await runVerifiedGeminiSynthesis({
    systemInstruction:
      'You are the ATLAS AACI Continuous Supervisory Monitor. Summarize system health, autonomous execution activity, risk posture, and operational anomalies using ONLY the provided telemetry facts. Never invent metrics. Strictly advisory-only; never claim to bypass Risk Guardian or unlock live capital.',
    userPrompt,
    sourceSnapshotId: summary.reportId,
    fallbackText: summary.deterministicBriefing,
    fallbackModelName: 'quant-deterministic-supervisor',
  });

  const guard = assertAaciAdvisoryPosture({
    advisoryOnly: synth.advisoryOnly,
    riskMutationProhibited: synth.riskMutationProhibited,
  });
  if (!guard.valid) {
    throw new Error(guard.reason);
  }

  return {
    briefingId: summary.reportId,
    capturedAtUtc: summary.capturedAtUtc,
    capturedAtEat: summary.capturedAtEat,
    postureScore: summary.postureScore,
    overallStatus: summary.overallStatus,
    headline: `ATLAS Supervisor ${summary.overallStatus} (${summary.postureScore}/100)`,
    narrative: synth.text,
    provider: synth.provider,
    modelUsed: synth.modelUsed,
    executionStatus: synth.executionStatus,
    isFallback: synth.isFallback,
    fallbackReason: synth.fallbackReason,
    latencyMs: synth.latencyMs,
    anomalies: summary.anomalies,
    planes: summary.planes,
    advisoryOnly: true,
    riskMutationProhibited: true,
  };
}
