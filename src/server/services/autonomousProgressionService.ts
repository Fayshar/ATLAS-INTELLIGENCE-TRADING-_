// Server Application Layer — 24/7 Non-Cash Autonomous Progression Engine (CASH_TRANSACTIONS_ONLY)
// Automatically advances verified Paper tiers (L0 -> L1 -> L2), verifies operational runbooks,
// and executes qualified L1 Co-Pilot proposals within strict Risk Guardian & Kill-Switch envelopes.
// Deposits/Withdrawals (CASH_TRANSACTIONS_ONLY) and L3+ Live Capital remain strictly locked to human operators.

import {
  AUTONOMY_LEVEL_ORDER,
  type AutonomyLevel,
  proposeAdministrativeAction,
} from '../../domain/masGovernance.ts';
import {
  OPERATIONAL_RUNBOOK_CATALOG,
  type DynamicRoadmapProgressSummary,
} from '../../domain/phase3Readiness.ts';
import { evaluateL3MicroSlicePreflight } from '../../domain/l3SupervisedLive.ts';
import { evaluateL3ReadinessChecklist } from './l3SupervisedLiveService.ts';
import { buildCausalDecisionScorecard } from './causalScorecardService.ts';
import { runAutonomousSelfInterrogationCycle } from './autonomousInterrogationService.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { flushOutboxPending } from '../workers/outboxRelayWorker.ts';
import {
  decideL1CopilotProposal,
  listL1CopilotProposals,
  scanAndStageL1CopilotCandidate,
} from './l1CopilotService.ts';
import {
  buildLiveDynamicRoadmapProgress,
  completeL0AndProgressToL1,
  completeL1AndProgressToL2,
  ensureL0VerificationPrerequisites,
  evaluateL1ReadinessChecklist,
  verifyOperationalRunbookWithChecks,
} from './productionService.ts';

export interface AutonomousProgressionOptions {
  nowMs?: number;
  runAllAvailableSteps?: boolean;
  force?: boolean;
  maxSteps?: number;
}

export interface AutonomousProgressionStepResult {
  progressed: boolean;
  stepsExecuted: number;
  actionsTaken: string[];
  previousLevel: AutonomyLevel;
  currentLevel: AutonomyLevel;
  envLiveTradingEnabled: boolean;
  haltedBySafety: boolean;
  governanceLocked: boolean;
  note: string;
  dynamicRoadmapProgress: DynamicRoadmapProgressSummary;
}

function broadcastProgressionUpdate(
  runtime: AtlasRuntime,
  nowMs: number,
  result: AutonomousProgressionStepResult,
  l3Checklist?: ReturnType<typeof evaluateL3ReadinessChecklist>,
  causalScorecard?: ReturnType<typeof buildCausalDecisionScorecard>
) {
  const mas = runtime.getMasGovernanceState();
  runtime.broadcastMarketMessage(
    {
      type: 'AUTONOMY_PROGRESSION_UPDATE',
      autonomyLevel: mas.autonomyLevel,
      liveTradingEnabled:
        mas.liveTradingEnabled && process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      activeTradingMode: runtime.systemState.activeTradingMode,
      l1CopilotSummary: listL1CopilotProposals(runtime, nowMs),
      l3Checklist: l3Checklist ?? null,
      causalScorecard: causalScorecard ?? null,
      dynamicRoadmapProgress: result.dynamicRoadmapProgress,
      lastAutoProgressionNote: result.note,
      actionsTaken: result.actionsTaken,
      serverTime: new Date(nowMs).toISOString(),
    },
    'AUTHENTICATED_PRIVATE'
  );
}

const activeProgressionRuntimes = new WeakSet<AtlasRuntime>();
const lastAutoReconcileMsByRuntime = new WeakMap<AtlasRuntime, number>();
const lastL3PreflightMsByRuntime = new WeakMap<AtlasRuntime, number>();
const lastInterrogationMsByRuntime = new WeakMap<AtlasRuntime, number>();

/**
 * Executes bounded 24/7 non-cash progression across Paper tiers (L0 -> L1 -> L2),
 * verifies operational runbooks, and approves qualified L1 Co-Pilot setups.
 * Cash deposits/withdrawals remain 100% blocked under CASH_TRANSACTIONS_ONLY, and
 * L3+ live capital remains locked unless ATLAS_LIVE_TRADING_ENABLED === 'true'.
 */
export async function stepAutonomousProgression(
  runtime: AtlasRuntime,
  options: AutonomousProgressionOptions = {}
): Promise<AutonomousProgressionStepResult> {
  const nowMs = options.nowMs ?? Date.now();
  const previousLevel = runtime.getMasGovernanceState().autonomyLevel;
  const envLiveTradingEnabled = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';

  if (activeProgressionRuntimes.has(runtime)) {
    const dyn = buildLiveDynamicRoadmapProgress(runtime);
    return {
      progressed: false,
      stepsExecuted: 0,
      actionsTaken: [],
      previousLevel,
      currentLevel: previousLevel,
      envLiveTradingEnabled,
      haltedBySafety: false,
      governanceLocked: false,
      note: 'Autonomous progression cycle already running.',
      dynamicRoadmapProgress: dyn,
    };
  }

  // Fail-closed safety halts on Kill-Switch or daily loss breach
  if (
    runtime.systemState.killSwitchActive ||
    runtime.getKillSwitchFsm().state !== 'ARMED'
  ) {
    const dyn = buildLiveDynamicRoadmapProgress(runtime);
    const note = `Autonomous progression halted safely (Kill-Switch ${runtime.getKillSwitchFsm().state}).`;
    runtime.cloudAutonomyState.lastAutoProgressionAtUtc = new Date(nowMs).toISOString();
    runtime.cloudAutonomyState.lastAutoProgressionNote = note;
    return {
      progressed: false,
      stepsExecuted: 0,
      actionsTaken: [],
      previousLevel,
      currentLevel: previousLevel,
      envLiveTradingEnabled,
      haltedBySafety: true,
      governanceLocked: false,
      note,
      dynamicRoadmapProgress: dyn,
    };
  }

  const { snapshot } = runtime.syncPaperRiskToSystemState();
  if (snapshot.dailyLossBreached) {
    const dyn = buildLiveDynamicRoadmapProgress(runtime);
    const note = 'Autonomous progression halted safely (Daily loss limit breached).';
    runtime.cloudAutonomyState.lastAutoProgressionAtUtc = new Date(nowMs).toISOString();
    runtime.cloudAutonomyState.lastAutoProgressionNote = note;
    return {
      progressed: false,
      stepsExecuted: 0,
      actionsTaken: [],
      previousLevel,
      currentLevel: previousLevel,
      envLiveTradingEnabled,
      haltedBySafety: true,
      governanceLocked: false,
      note,
      dynamicRoadmapProgress: dyn,
    };
  }

  activeProgressionRuntimes.add(runtime);
  try {
    await flushOutboxPending(runtime, undefined, { respectBackoff: false });
    await ensureL0VerificationPrerequisites(runtime);

    const actionsTaken: string[] = [];
    let stepsExecuted = 0;
    const autoPolicyActive =
      runtime.cloudAutonomyState.autoProgressLevelsAndPhases || Boolean(options.force);
    const runAllSteps = options.runAllAvailableSteps !== false;
    const maxSteps =
      typeof options.maxSteps === 'number' && options.maxSteps > 0
        ? options.maxSteps
        : runAllSteps
        ? 8
        : 1;

    if (autoPolicyActive && runtime.cloudAutonomyState.autoVerifyOperationalRunbooks) {
      const p3 = runtime.getPhase3State();
      for (const rb of OPERATIONAL_RUNBOOK_CATALOG) {
        if (!p3.verifiedRunbooks[rb.runbookId]?.passed) {
          const check = verifyOperationalRunbookWithChecks(
            runtime,
            rb.runbookId,
            'sys:atlas.autonomous@atlas.autonomous'
          );
          if (check.passed) {
            actionsTaken.push(`Verified runbook ${rb.runbookId}`);
          }
        }
      }
    }

    if (autoPolicyActive) {
      // Step A: Paper L0 -> L1 promotion when prerequisites pass
      if (
        stepsExecuted < maxSteps &&
        runtime.getMasGovernanceState().autonomyLevel === 'L0_SHADOW_PAPER'
      ) {
        const l0Prom = await completeL0AndProgressToL1(runtime, {
          requesterUid: 'sys:atlas.autonomous',
          requesterEmail: 'planner@atlas.autonomous',
          approverUid: 'sys:atlas.autonomous',
          approverEmail: 'risk@atlas.autonomous',
          approverRole: 'ADMIN',
          mfaStepUpVerified: false,
          autonomousPaperPolicy: true,
        });
        if (l0Prom.ok && !l0Prom.alreadyProgressed) {
          stepsExecuted += 1;
          actionsTaken.push('Promoted Paper tier L0_SHADOW_PAPER -> L1_ASSISTED_COPILOT');
        }
      }

      // Step B: At L1_ASSISTED_COPILOT, ensure at least 1 qualified L1 Co-Pilot execution & promote L1 -> L2
      if (
        stepsExecuted < maxSteps &&
        runtime.getMasGovernanceState().autonomyLevel === 'L1_ASSISTED_COPILOT'
      ) {
        if (runtime.cloudAutonomyState.autoExecuteL1Copilot) {
          let summary = listL1CopilotProposals(runtime, nowMs);
          if (summary.pendingCount === 0) {
            scanAndStageL1CopilotCandidate(runtime, { nowMs });
            summary = listL1CopilotProposals(runtime, nowMs);
          }
          const topPending = summary.proposals.find(
            (p) => p.status === 'PENDING_OPERATOR_SIGNOFF'
          );
          if (topPending) {
            const dec = decideL1CopilotProposal(runtime, {
              proposalId: topPending.proposalId,
              action: 'APPROVE',
              operatorUid: 'sys:atlas-autonomous-copilot',
              operatorEmail: 'copilot@atlas.autonomous',
              operatorRole: 'ADMIN',
              note: 'Autonomous 24/7 L1 Co-Pilot approval (CASH_TRANSACTIONS_ONLY)',
              nowMs,
            });
            if (dec.ok) {
              stepsExecuted += 1;
              actionsTaken.push(
                `Auto-approved L1 Co-Pilot ${topPending.proposalId} (${topPending.symbol} ${topPending.side})`
              );
            }
          }
        }

        if (stepsExecuted < maxSteps) {
          const l1Checklist = evaluateL1ReadinessChecklist(runtime);
          if (l1Checklist.allL1PrerequisitesPassed) {
            const l1Prom = await completeL1AndProgressToL2(runtime, {
              requesterUid: 'sys:atlas.autonomous',
              requesterEmail: 'planner@atlas.autonomous',
              approverUid: 'sys:atlas.autonomous',
              approverEmail: 'risk@atlas.autonomous',
              approverRole: 'ADMIN',
              mfaStepUpVerified: false,
              autonomousPaperPolicy: true,
            });
            if (l1Prom.ok && !l1Prom.alreadyProgressed) {
              stepsExecuted += 1;
              actionsTaken.push(
                'Promoted Paper tier L1_ASSISTED_COPILOT -> L2_GUARDED_PAPER_AUTO'
              );
            }
          }
        }
      }
    }

    let latestL3Checklist: ReturnType<typeof evaluateL3ReadinessChecklist> | undefined;
    const selfEvolutionActive =
      autoPolicyActive && runtime.cloudAutonomyState.selfEvolutionEnabled !== false;

    if (selfEvolutionActive) {
      // Self-healing: if reconciliation drift or uncertain symbols appear, sweep autonomously (60s cooldown)
      const brokersSummary = runtime.getBrokerOverviewPayload().summary;
      const lastReconMs = lastAutoReconcileMsByRuntime.get(runtime) ?? 0;
      if (
        (brokersSummary.openDriftCount > 0 || brokersSummary.uncertainSymbolsCount > 0) &&
        nowMs - lastReconMs >= 60_000
      ) {
        lastAutoReconcileMsByRuntime.set(runtime, nowMs);
        const recon = runtime.runFullFinancialReconciliation({
          actorId: 'sys:atlas-self-evolution',
          actorRole: 'ADMIN',
        });
        runtime.cloudAutonomyState.autoDriftReconciliationsCount =
          (runtime.cloudAutonomyState.autoDriftReconciliationsCount ?? 0) + 1;
        actionsTaken.push(
          `Auto-reconciled broker/ledger drift (${recon.report.overallStatus}, openDrift=${recon.report.openDriftCount})`
        );
      }

      // Autonomous Self-Interrogation: attend to ATLAS's own questions, anomalies & learning memory on a 5m cadence or when drift appears
      const lastInterrogationMs = lastInterrogationMsByRuntime.get(runtime) ?? 0;
      const shouldInterrogate =
        brokersSummary.openDriftCount > 0 ||
        brokersSummary.uncertainSymbolsCount > 0 ||
        nowMs - lastInterrogationMs >= 300_000;
      if (shouldInterrogate) {
        lastInterrogationMsByRuntime.set(runtime, nowMs);
        try {
          const interr = runAutonomousSelfInterrogationCycle(runtime, {
            nowMs,
            actorEmail: 'sys:atlas-self-evolution',
          });
          if (interr.cycle.autoResolvedCount > 0 || interr.newEscalations.length > 0) {
            actionsTaken.push(
              `Self-interrogation: ${interr.cycle.probesEvaluated} probes · ${interr.cycle.autoResolvedCount} resolved · ${interr.newEscalations.length} escalated`
            );
          }
        } catch {
          // Non-blocking: self-interrogation must never halt autonomous supervision
        }
      }

      // Step C: Continuous L3 Readiness Evaluation, Dry-Run Shadow Preflight & Pending Proposal Staging
      const levelNowIdx = AUTONOMY_LEVEL_ORDER.indexOf(
        runtime.getMasGovernanceState().autonomyLevel
      );
      if (levelNowIdx >= AUTONOMY_LEVEL_ORDER.indexOf('L2_GUARDED_PAPER_AUTO')) {
        const l3Checklist = evaluateL3ReadinessChecklist(runtime);
        latestL3Checklist = l3Checklist;
        const readinessPct = Math.round(
          (l3Checklist.passedCount / Math.max(1, l3Checklist.totalCount)) * 100
        );
        const prevReadinessPct = runtime.cloudAutonomyState.lastL3ReadinessPct ?? -1;
        runtime.cloudAutonomyState.lastL3ReadinessPct = readinessPct;
        runtime.cloudAutonomyState.lastL3ReadinessAtUtc = new Date(nowMs).toISOString();

        const lastPreflightMs = lastL3PreflightMsByRuntime.get(runtime) ?? 0;
        if (prevReadinessPct !== readinessPct || nowMs - lastPreflightMs >= 300_000) {
          lastL3PreflightMsByRuntime.set(runtime, nowMs);
          const dryRun = evaluateL3MicroSlicePreflight({
            symbol: 'MES',
            side: 'BUY',
            quantity: 1,
            entryPrice: 50,
            stopPrice: 44,
            takeProfitPrice: 65,
            atr14: 4,
            estimatedFeeUsd: 0.25,
            providerId: 'IBKR',
            orderType: 'LIMIT',
            postOnly: true,
            currentOpenLivePositionsCount: 0,
            currentDailyLiveLossUsd: 0,
            ibkrVerified:
              l3Checklist.items.find((i) => i.id === 'L3_LIVE_BROKER_VAULT_SEALED')?.passed ??
              false,
            checklist: l3Checklist,
          });
          runtime.cloudAutonomyState.lastL3PreflightVerdict = dryRun.verdict;
          runtime.cloudAutonomyState.lastL3PreflightSummary = dryRun.summary;
          if (prevReadinessPct !== readinessPct) {
            actionsTaken.push(
              `L3 readiness evolved to ${readinessPct}% (${l3Checklist.passedCount}/${l3Checklist.totalCount} gates · preflight=${dryRun.verdict})`
            );
          }
        }

        // Auto-stage a PENDING (non-executed) MAS promotion proposal when 100% of internal & quant gates pass.
        // Live execution remains strictly locked behind human dual-control + step-up MFA + env flag.
        const nonExternalItems = l3Checklist.items.filter(
          (i) => i.category !== 'EXTERNAL_LOCK'
        );
        const allNonExternalPassed =
          nonExternalItems.length > 0 && nonExternalItems.every((i) => i.passed);
        const masNow = runtime.getMasGovernanceState();
        const existingPendingL3Proposal = masNow.actions.some(
          (a) =>
            a.actionType === 'AUTONOMY_CHANGE' &&
            a.status === 'PENDING' &&
            String(a.payload?.targetAutonomyLevel ?? '') === 'L3_SUPERVISED_LIVE'
        );
        if (allNonExternalPassed && !existingPendingL3Proposal) {
          const staged = proposeAdministrativeAction(masNow, {
            moduleId: 'GOVERNANCE_POLICY',
            actionType: 'AUTONOMY_CHANGE',
            summary:
              '[AUTO-STAGED] L3 Supervised Live: 100% of internal & quant gates passed — awaiting human dual-control MFA and external unlock.',
            payload: {
              targetAutonomyLevel: 'L3_SUPERVISED_LIVE',
              readinessPct,
              passedCount: l3Checklist.passedCount,
              totalCount: l3Checklist.totalCount,
              stagedBySelfEvolution: true,
            },
            requesterUid: 'sys:atlas-self-evolution',
            requesterEmail: 'evolution@atlas.autonomous',
            requesterRole: 'ADMIN',
            nowIso: new Date(nowMs).toISOString(),
          });
          runtime.setMasGovernanceState(staged.state);
          runtime.cloudAutonomyState.l3ReadinessProposalStagedAtUtc = new Date(nowMs).toISOString();
          runtime.appendServerAudit({
            actor: 'ATLAS_SELF_EVOLUTION',
            action: 'L3_PROMOTION_PROPOSAL_AUTO_STAGED',
            details: `${staged.action.actionId}: 100% internal & quant gates passed (${l3Checklist.passedCount}/${l3Checklist.totalCount} total). Awaiting human dual-control MFA + external live unlock.`,
            plane: 'P2_CONTROL_PLANE',
          });
          actionsTaken.push(
            `Auto-staged pending L3 promotion proposal ${staged.action.actionId} (human MFA + external unlock required)`
          );
          stepsExecuted += 1;
        }
      }
    }

    let latestCausalScorecard: ReturnType<typeof buildCausalDecisionScorecard> | undefined;
    try {
      latestCausalScorecard = buildCausalDecisionScorecard(runtime);
      runtime.cloudAutonomyState.lastCausalExpectancyUsd =
        latestCausalScorecard.decisions.closedTradesCount > 0
          ? latestCausalScorecard.decisions.netExpectancyUsd
          : null;
      runtime.cloudAutonomyState.lastCausalCalibrationStatus =
        latestCausalScorecard.calibration.status;
      runtime.cloudAutonomyState.lastCausalRecommendation =
        latestCausalScorecard.recommendations[0] ?? null;
    } catch {
      // Non-blocking: scorecard computation must never halt the autonomous loop
    }

    const currentLevel = runtime.getMasGovernanceState().autonomyLevel;
    const levelIdx = AUTONOMY_LEVEL_ORDER.indexOf(currentLevel);
    runtime.cloudAutonomyState.autoProgressionStepsCompleted += stepsExecuted;
    runtime.cloudAutonomyState.lastAutoProgressionAtUtc = new Date(nowMs).toISOString();

    const l3PctSuffix =
      latestL3Checklist !== undefined
        ? ` · L3 readiness ${Math.round((latestL3Checklist.passedCount / Math.max(1, latestL3Checklist.totalCount)) * 100)}% (${latestL3Checklist.passedCount}/${latestL3Checklist.totalCount})`
        : '';

    const note = !autoPolicyActive
      ? `Auto-progression paused by operator at ${currentLevel} (${levelIdx}/5).`
      : currentLevel === 'L2_GUARDED_PAPER_AUTO' && !envLiveTradingEnabled
      ? `24/7 Self-Evolution active at ${currentLevel} (${levelIdx}/5)${l3PctSuffix} · CASH_TRANSACTIONS_ONLY firewall active (L3+ live locked by env).`
      : actionsTaken.length > 0
      ? `24/7 Autonomy (${currentLevel}): ${actionsTaken.join(' · ')}`
      : `24/7 Autonomy nominal at ${currentLevel} (${levelIdx}/5)${l3PctSuffix} · CASH_TRANSACTIONS_ONLY firewall active.`;

    runtime.cloudAutonomyState.lastAutoProgressionNote = note;
    runtime.persistServerState();

    const dyn = buildLiveDynamicRoadmapProgress(runtime);
    const result: AutonomousProgressionStepResult = {
      progressed: stepsExecuted > 0 || actionsTaken.length > 0,
      stepsExecuted,
      actionsTaken,
      previousLevel,
      currentLevel,
      envLiveTradingEnabled,
      haltedBySafety: false,
      governanceLocked: false,
      note,
      dynamicRoadmapProgress: dyn,
    };

    broadcastProgressionUpdate(runtime, nowMs, result, latestL3Checklist, latestCausalScorecard);
    return result;
  } finally {
    activeProgressionRuntimes.delete(runtime);
  }
}
