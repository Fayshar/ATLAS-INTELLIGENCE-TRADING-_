// Server Application Layer — 24/7 Non-Cash Autonomous Progression Engine (CASH_TRANSACTIONS_ONLY)
// Automatically advances verified Paper tiers (L0 -> L1 -> L2), verifies operational runbooks,
// and executes qualified L1 Co-Pilot proposals within strict Risk Guardian & Kill-Switch envelopes.
// Deposits/Withdrawals (CASH_TRANSACTIONS_ONLY) and L3+ Live Capital remain strictly locked to human operators.

import {
  AUTONOMY_LEVEL_ORDER,
  type AutonomyLevel,
} from '../../domain/masGovernance.ts';
import {
  OPERATIONAL_RUNBOOK_CATALOG,
  type DynamicRoadmapProgressSummary,
} from '../../domain/phase3Readiness.ts';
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
  result: AutonomousProgressionStepResult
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
      dynamicRoadmapProgress: result.dynamicRoadmapProgress,
      lastAutoProgressionNote: result.note,
      actionsTaken: result.actionsTaken,
      serverTime: new Date(nowMs).toISOString(),
    },
    'AUTHENTICATED_PRIVATE'
  );
}

const activeProgressionRuntimes = new WeakSet<AtlasRuntime>();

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

    const currentLevel = runtime.getMasGovernanceState().autonomyLevel;
    const levelIdx = AUTONOMY_LEVEL_ORDER.indexOf(currentLevel);
    runtime.cloudAutonomyState.autoProgressionStepsCompleted += stepsExecuted;
    runtime.cloudAutonomyState.lastAutoProgressionAtUtc = new Date(nowMs).toISOString();

    const note = !autoPolicyActive
      ? `Auto-progression paused by operator at ${currentLevel} (${levelIdx}/5).`
      : currentLevel === 'L2_GUARDED_PAPER_AUTO' && !envLiveTradingEnabled
      ? `24/7 Guarded Paper Autonomous active at ${currentLevel} (${levelIdx}/5) · CASH_TRANSACTIONS_ONLY firewall active (L3+ live locked by env).`
      : actionsTaken.length > 0
      ? `24/7 Autonomy (${currentLevel}): ${actionsTaken.join(' · ')}`
      : `24/7 Autonomy nominal at ${currentLevel} (${levelIdx}/5) · CASH_TRANSACTIONS_ONLY firewall active.`;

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

    broadcastProgressionUpdate(runtime, nowMs, result);
    return result;
  } finally {
    activeProgressionRuntimes.delete(runtime);
  }
}
