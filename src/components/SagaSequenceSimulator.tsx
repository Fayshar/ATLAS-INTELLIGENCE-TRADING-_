import React, { useState, useEffect } from 'react';
import { SagaStep } from '../types/atlas';
import { SAGA_SEQUENCE_STEPS } from '../data/mockInstrumentData';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  ArrowRight,
  Layers,
  FileCode,
} from 'lucide-react';

interface SagaSequenceSimulatorProps {
  onTriggerKillSwitch?: () => void;
}

export const SagaSequenceSimulator: React.FC<SagaSequenceSimulatorProps> = () => {
  const [scenario, setScenario] = useState<'NOMINAL' | 'RISK_REJECT' | 'TIMEOUT_GUARD' | 'POST_BREACH'>('NOMINAL');
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playSpeedMs, setPlaySpeedMs] = useState<number>(1400);

  const getScenarioSteps = (): SagaStep[] => {
    if (scenario === 'RISK_REJECT') {
      return [
        SAGA_SEQUENCE_STEPS[0],
        SAGA_SEQUENCE_STEPS[1],
        SAGA_SEQUENCE_STEPS[2],
        SAGA_SEQUENCE_STEPS[3],
        SAGA_SEQUENCE_STEPS[4],
        SAGA_SEQUENCE_STEPS[5],
        SAGA_SEQUENCE_STEPS[6],
        {
          stepNumber: 8,
          from: 'Risk Guardian (Pre-Trade)',
          to: 'Orchestrator (Saga)',
          action: 'REJECT (rule: SINGLE_TICKET_NOTIONAL_CAP, reservation = RELEASED)',
          description: 'Risk engine halts admission: order notional breaches single-ticket ceiling ($2,500,000) or VaR limit. Grant rejected and reservation released.',
          branch: 'RISK_REJECT',
          payload: {
            rgDecisionOutcome: 'REJECT',
            grantState: 'REJECTED',
            reservationState: 'RELEASED',
            rule: 'SINGLE_TICKET_NOTIONAL_CAP',
            breachValue: 2750000.0,
            limit: 2500000.0,
          },
        },
        {
          stepNumber: 9,
          from: 'Orchestrator (Saga)',
          to: 'Audit Service',
          action: 'Record rejection + rationale',
          description: 'Rejection event and mathematical breach proof logged to tamper-proof audit trail.',
          branch: 'RISK_REJECT',
          payload: { auditAction: 'ORDER_VETOED_BY_RISK_GUARDIAN', correlationId: 'CORR-SAGA-89412' },
        },
        {
          stepNumber: 10,
          from: 'Orchestrator (Saga)',
          to: 'Express Control Gateway',
          action: '422 RiskRejected (orderState = REJECTED)',
          description: 'Saga engine terminates Order FSM with state=REJECTED and propagates HTTP 422 error code to Express gateway.',
          branch: 'RISK_REJECT',
          payload: { httpStatus: 422, error: 'RiskRejected', orderState: 'REJECTED', message: 'Pre-trade notional cap breached' },
        },
        {
          stepNumber: 11,
          from: 'Express Control Gateway',
          to: 'Execution Desk (UI)',
          action: 'Surface deterministic risk rejection banner',
          description: 'UI displays alert explaining the risk gate violation and exact breach values.',
          branch: 'RISK_REJECT',
          payload: { alertType: 'ERROR', displayMessage: 'Order Vetoed: Single-ticket notional cap exceeded.' },
        },
      ];
    }

    if (scenario === 'TIMEOUT_GUARD') {
      return [
        ...SAGA_SEQUENCE_STEPS.slice(0, 16),
        {
          stepNumber: 17,
          from: 'OMS',
          to: 'OMS (Timeout Guard)',
          action: 'Timer expired (No ACK from venue within 500ms)',
          description: 'Venue response exceeded SLA threshold. Order FSM transitions ACKNOWLEDGED -> UNKNOWN and forbids blind retries.',
          branch: 'TIMEOUT_GUARD',
          payload: { timerThresholdMs: 500, elapsedMs: 540, orderId: 'ORD-991204', orderState: 'UNKNOWN', blindRetryAllowed: false },
        },
        {
          stepNumber: 18,
          from: 'OMS',
          to: 'Broker Adapter',
          action: 'QueryOrder (sim_venue_order_id = SIM-918237410)',
          description: 'OMS queries venue status via read-only reconciliation probe instead of resubmitting a duplicate order.',
          branch: 'TIMEOUT_GUARD',
          payload: { queryType: 'ORDER_STATUS_PROBE', clOrdId: 'ATLAS_ORD_991204' },
        },
        {
          stepNumber: 19,
          from: 'Broker Adapter',
          to: 'Exchange / Broker',
          action: 'Read-only status inquiry',
          description: 'Adapter dispatches status poll to verify venue book truth before allowing any symbol admission.',
          branch: 'TIMEOUT_GUARD',
          payload: { path: 'GET /api/orders/SIM-918237410/status (simulated)' },
        },
        {
          stepNumber: 20,
          from: 'Exchange / Broker',
          to: 'Broker Adapter',
          action: 'Status (UNKNOWN / PENDING)',
          description: 'Venue returns ambiguous state: execution outcome unconfirmed.',
          branch: 'TIMEOUT_GUARD',
          payload: { venueStatus: 'UNKNOWN', code: -1003 },
        },
        {
          stepNumber: 21,
          from: 'Broker Adapter',
          to: 'OMS',
          action: 'UNKNOWN -> UNKNOWN_PENDING_RECONCILIATION',
          description: 'OMS transitions Order FSM to RECONCILIATION_REQUIRED (UNKNOWN_PENDING_RECONCILIATION) and locks retry attempts.',
          branch: 'TIMEOUT_GUARD',
          payload: { orderState: 'RECONCILIATION_REQUIRED', uiAlias: 'UNKNOWN_PENDING_RECONCILIATION', retryBlocked: true },
        },
        {
          stepNumber: 22,
          from: 'OMS',
          to: 'Event Bus',
          action: 'OrderStateUncertain (Halt new orders on BTC/USD)',
          description: 'Hard invariant: halts all new admissions on BTC/USD until venue reconciliation proof clears the uncertain state.',
          branch: 'TIMEOUT_GUARD',
          payload: { event: 'OrderStateUncertain', symbol: 'BTC/USD', haltNewOrdersForSymbol: true },
        },
      ];
    }

    if (scenario === 'POST_BREACH') {
      return [
        ...SAGA_SEQUENCE_STEPS.slice(0, 23),
        {
          stepNumber: 24,
          from: 'Post-Trade Risk',
          to: 'Post-Trade Risk',
          action: 'Drawdown > limit ($54,200 > $50,000 threshold)',
          description: 'Market shock after Fill #1 creates mark-to-market loss exceeding hard daily drawdown stop.',
          branch: 'POST_RISK_BREACH',
          payload: { dailyLossUsd: 54200.0, drawdownCapUsd: 50000.0, marginFloorViolation: true },
        },
        {
          stepNumber: 25,
          from: 'Post-Trade Risk',
          to: 'Event Bus',
          action: 'RiskBreach (CRITICAL)',
          description: 'Post-trade engine publishes emergency RiskBreach event onto high-priority outbox channel.',
          branch: 'POST_RISK_BREACH',
          payload: { event: 'RiskBreach', severity: 'CRITICAL', rule: 'DAILY_DRAWDOWN_STOP_BREACHED' },
        },
        {
          stepNumber: 26,
          from: 'Event Bus',
          to: 'Orchestrator (Saga)',
          action: 'Engage 3-State Kill Switch (ARMED -> TRIGGERED)',
          description: 'Saga engine transitions Kill Switch FSM to TRIGGERED and blocks all new risk-increasing entries.',
          branch: 'POST_RISK_BREACH',
          payload: { killSwitchState: 'TRIGGERED', triggeredBy: 'POST_TRADE_BREACH_AUTOMATION' },
        },
        {
          stepNumber: 27,
          from: 'Orchestrator (Saga)',
          to: 'OMS',
          action: 'Block new admissions & preserve working orders',
          description: 'OMS blocks new admissions while preserving resting working orders and allowing risk-reducing exits.',
          branch: 'POST_RISK_BREACH',
          payload: { command: 'BLOCK_NEW_ADMISSIONS_AND_PRESERVE_WORKING_ORDERS', riskReducingExitsAllowed: true },
        },
        {
          stepNumber: 28,
          from: 'OMS',
          to: 'Broker Adapter',
          action: 'Revoke unused ECDSA grants (REVOKED) & reconcile book',
          description: 'Unused pre-trade ECDSA grants and unconsumed reservations transition to REVOKED pending recovery.',
          branch: 'POST_RISK_BREACH',
          payload: { grantState: 'REVOKED', reservationState: 'REVOKED', preservedWorkingOrders: true },
        },
        {
          stepNumber: 29,
          from: 'Orchestrator (Saga)',
          to: 'Execution Desk (UI)',
          action: 'Create CRITICAL Incident (Requires RECOVERY_REQUIRED -> MFA Reset)',
          description: 'UI logs CRITICAL incident; re-arming requires BEGIN_RECOVERY reconciliation check plus step-up MFA.',
          branch: 'POST_RISK_BREACH',
          payload: { alertTitle: 'EMERGENCY KILL SWITCH TRIGGERED', incidentId: 'INC-CRIT-992', recoveryRequiresMfa: true },
        },
      ];
    }

    return SAGA_SEQUENCE_STEPS;
  };

  const steps = getScenarioSteps();
  const currentStep = steps[currentStepIndex] || steps[0];

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    if (isPlaying) {
      timer = setInterval(() => {
        setCurrentStepIndex((prev) => {
          if (prev >= steps.length - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, playSpeedMs);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isPlaying, steps.length, playSpeedMs]);

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex items-center justify-between flex-wrap gap-4 p-4 atlas-glass-panel-glow rounded-xl">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-100">
              Distributed Saga &amp; Order Lifecycle Sequence Simulator
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            Simulated walkthrough (L0 Shadow/Paper Governance Mode · Express Control Gateway · ECDSA-P256 Risk Grant &amp; Reservation FSM).
          </p>
        </div>

        {/* Scenario Selector */}
        <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg text-xs font-mono overflow-x-auto">
          {[
            { id: 'NOMINAL', label: '1. Nominal 2-Stage Fill' },
            { id: 'RISK_REJECT', label: '2. Alt: Risk REJECT' },
            { id: 'TIMEOUT_GUARD', label: '3. Par: Timeout Guard' },
            { id: 'POST_BREACH', label: '4. Opt: Post-Breach Kill' },
          ].map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                setScenario(sc.id as typeof scenario);
                setCurrentStepIndex(0);
                setIsPlaying(false);
              }}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scenario === sc.id
                  ? 'atlas-nav-active text-blue-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {sc.label}
            </button>
          ))}
        </div>
      </div>

      {/* Playback Controls & Progress Bar */}
      <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCurrentStepIndex(0);
                setIsPlaying(false);
              }}
              className="p-1.5 atlas-glass-subnode text-slate-300 rounded-md"
              title="Reset to Step 1"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCurrentStepIndex((prev) => Math.max(0, prev - 1))}
              disabled={currentStepIndex === 0}
              className="p-1.5 atlas-glass-subnode text-slate-300 rounded-md disabled:opacity-40"
              title="Previous Step"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying(!isPlaying)}
              className="px-4 py-1.5 atlas-btn-primary font-semibold text-xs rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPlaying ? 'Pause' : 'Play Sequence'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCurrentStepIndex((prev) => Math.min(steps.length - 1, prev + 1))}
              disabled={currentStepIndex === steps.length - 1}
              className="p-1.5 atlas-glass-subnode text-slate-300 rounded-md disabled:opacity-40"
              title="Next Step"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <span className="text-xs font-mono text-slate-400 ml-2 tabular-nums">
              Step <span className="text-slate-100 font-bold">{currentStepIndex + 1}</span> of <span className="text-slate-100">{steps.length}</span>
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg text-xs font-mono text-slate-400">
            <span className="px-2 text-slate-400">Speed:</span>
            {[800, 1400, 2200].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setPlaySpeedMs(spd)}
                className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 ${
                  playSpeedMs === spd ? 'atlas-nav-active text-blue-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {spd === 800 ? 'Fast' : spd === 1400 ? 'Normal' : 'Slow'}
              </button>
            ))}
          </div>
        </div>

        <div className="w-full bg-slate-900/15 dark:bg-slate-950/60 border border-slate-300/70 dark:border-slate-700/60 h-2 rounded overflow-hidden flex">
          {steps.map((st, idx) => (
            <div
              key={idx}
              onClick={() => setCurrentStepIndex(idx)}
              className={`flex-1 h-full cursor-pointer transition-colors ${
                idx === currentStepIndex
                  ? 'bg-blue-400'
                  : idx < currentStepIndex
                  ? 'bg-emerald-500/70'
                  : 'bg-blue-500/[0.06] hover:bg-blue-500/20'
              }`}
              title={`Step ${idx + 1}: ${st.action}`}
            />
          ))}
        </div>
      </div>

      {/* Active Step Showcase */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 flex-wrap gap-2 text-xs font-mono tabular-nums">
          <div className="flex items-center gap-2">
            <span className="font-bold text-blue-400">
              STEP {currentStep.stepNumber.toString().padStart(2, '0')}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span
              className={`font-bold ${
                currentStep.branch === 'RISK_REJECT'
                  ? 'text-rose-400'
                  : currentStep.branch === 'TIMEOUT_GUARD'
                  ? 'text-blue-300'
                  : currentStep.branch === 'POST_RISK_BREACH'
                  ? 'text-rose-400'
                  : 'text-slate-300'
              }`}
            >
              {currentStep.branch}
            </span>
          </div>

          <div className="text-slate-400">
            Simulated Trace · Correlation CORR-SAGA-89412 · L0 Shadow/Paper
          </div>
        </div>

        {/* Sender -> Receiver */}
        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 items-center text-center divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04]">
          <div className="p-3">
            <span className="text-[10px] font-mono text-slate-400 block uppercase">Sender Entity</span>
            <span className="text-sm font-bold text-slate-100 font-mono mt-0.5 block">{currentStep.from}</span>
          </div>

          <div className="p-3 flex flex-col items-center justify-center">
            <div className="text-xs font-mono font-bold text-blue-300 flex items-center gap-1.5 mb-1.5">
              <span>{currentStep.action}</span>
              <ArrowRight className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            </div>
            <div className="w-full bg-blue-500/35 h-0.5" />
          </div>

          <div className="p-3">
            <span className="text-[10px] font-mono text-slate-400 block uppercase">Recipient Entity</span>
            <span className="text-sm font-bold text-slate-100 font-mono mt-0.5 block">{currentStep.to}</span>
          </div>
        </div>

        <div className="border-t border-slate-300/70 dark:border-slate-700/60 pt-3 text-xs text-slate-300 leading-relaxed font-sans">
          <span className="font-semibold text-slate-100 mr-1.5">Operational Protocol:</span>
          {currentStep.description}
        </div>

        {currentStep.payload && (
          <div className="p-3.5 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60 pb-1.5">
              <span className="flex items-center gap-1.5">
                <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>Wire Message Payload &amp; Headers (Simulated)</span>
              </span>
              <span className="text-[10px]">JSON Contract</span>
            </div>
            <pre className="text-slate-300 text-[11px] overflow-x-auto max-h-40 leading-tight">
              {JSON.stringify(currentStep.payload, null, 2)}
            </pre>
          </div>
        )}
      </div>

      {/* Full Sequence Timeline Table */}
      <div className="atlas-glass-panel rounded-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 px-4 py-3">
          <span className="text-xs font-bold font-mono text-slate-200">
            SEQUENCE STEP LEDGER ({steps.length} TRANSITIONS)
          </span>
          <span className="text-xs font-mono text-slate-400">Click any row to inspect</span>
        </div>

        <div className="overflow-x-auto max-h-64">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase">
                <th className="py-2.5 px-3 whitespace-nowrap">#</th>
                <th className="py-2.5 px-3 whitespace-nowrap">From</th>
                <th className="py-2.5 px-3 whitespace-nowrap">To</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Branch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {steps.map((st, i) => (
                <tr
                  key={i}
                  onClick={() => setCurrentStepIndex(i)}
                  className={`cursor-pointer transition-colors ${
                    i === currentStepIndex
                      ? 'bg-blue-500/12 text-blue-200 font-bold'
                      : 'hover:bg-blue-500/5 text-slate-300'
                  }`}
                >
                  <td className="py-2.5 px-3 text-slate-400 text-[11px]">{st.stepNumber}</td>
                  <td className="py-2.5 px-3 truncate max-w-[140px]">{st.from}</td>
                  <td className="py-2.5 px-3 truncate max-w-[140px]">{st.to}</td>
                  <td className="py-2.5 px-3 truncate max-w-[280px]">{st.action}</td>
                  <td className="py-2.5 px-3 text-[10px] text-slate-400">{st.branch}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
