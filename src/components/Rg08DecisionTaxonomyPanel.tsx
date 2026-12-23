import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Gauge,
  OctagonX,
  PauseOctagon,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  type AuthorizationStepId,
  type RgDecisionOutcome8,
  classifyRiskGuardianDecision8,
} from '../domain/riskAuthorization';

export type DecisionTier = 'PERMITTED' | 'CAUTION' | 'PROTECTIVE';

interface Rg08DecisionSpec {
  id: RgDecisionOutcome8;
  index: string;
  title: string;
  shortCode: string;
  tier: DecisionTier;
  tierLabel: string;
  summary: string;
  grantAllowed: boolean;
  triggers: string[];
  systemResponse: string[];
  playbook: string;
  icon: React.ComponentType<{ className?: string }>;
  swatch: {
    segment: string;
    segmentIdle: string;
    cardActive: string;
    cardIdle: string;
    iconBgActive: string;
    iconBgIdle: string;
    iconText: string;
    titleText: string;
    accentText: string;
    ring: string;
    detailSurface: string;
    button: string;
  };
}

const TIER_META: Record<
  DecisionTier,
  { label: string; description: string; headingClass: string; dividerClass: string }
> = {
  PERMITTED: {
    label: 'Permitted',
    description: 'Cleared for execution with full or bounded limits',
    headingClass: 'text-emerald-800/85 dark:text-emerald-300/85',
    dividerClass: 'border-emerald-200/80 dark:border-emerald-800/35',
  },
  CAUTION: {
    label: 'Caution & Hold',
    description: 'Pause, throttle, or re-evaluate before routing',
    headingClass: 'text-slate-700 dark:text-slate-300',
    dividerClass: 'border-slate-200/90 dark:border-slate-700/60',
  },
  PROTECTIVE: {
    label: 'Protective Blocks',
    description: 'Hard veto, venue suspension, or full halt',
    headingClass: 'text-slate-700 dark:text-slate-300',
    dividerClass: 'border-slate-200/90 dark:border-slate-700/60',
  },
};

const NEUTRAL_SWATCH: Rg08DecisionSpec['swatch'] = {
  segment: 'bg-slate-600/85 dark:bg-slate-300/75',
  segmentIdle: 'bg-slate-400/25 dark:bg-slate-500/20',
  cardActive:
    'border-slate-500/60 dark:border-slate-400/55 bg-slate-100/90 dark:bg-slate-800/65',
  cardIdle:
    'border-slate-200/85 dark:border-slate-700/55 bg-slate-50/55 dark:bg-slate-900/35 hover:border-slate-400/65 dark:hover:border-slate-500/60 hover:bg-slate-100/65 dark:hover:bg-slate-800/45',
  iconBgActive: 'bg-slate-600 dark:bg-slate-600/85 text-white',
  iconBgIdle: 'bg-slate-200/70 dark:bg-slate-700/55 text-slate-600 dark:text-slate-300',
  iconText: 'text-slate-600 dark:text-slate-300',
  titleText: 'text-slate-900 dark:text-slate-100',
  accentText: 'text-slate-600 dark:text-slate-300',
  ring: 'ring-1 ring-slate-400/55 dark:ring-slate-500/55',
  detailSurface:
    'border-slate-300/80 dark:border-slate-600/50 bg-slate-50/85 dark:bg-slate-900/70',
  button:
    'bg-slate-700 hover:bg-slate-600 dark:bg-slate-700/85 dark:hover:bg-slate-600/90 text-white border border-slate-600/50',
};

const RG08_SPECS: readonly Rg08DecisionSpec[] = [
  {
    id: 'APPROVE',
    index: '01',
    title: 'Approve',
    shortCode: 'APPROVE',
    tier: 'PERMITTED',
    tierLabel: 'Permitted',
    summary: 'Full risk clearance with no active restrictions',
    grantAllowed: true,
    triggers: [
      'All 8 Risk Guardian steps pass',
      'Live mode enabled with N >= 30 OOS samples',
      'No kill switch, loss breach, blackout, or vol shock',
    ],
    systemResponse: [
      'Issues single-use short-lived authorization token',
      'Routes order with standard protective SL/TP brackets',
    ],
    playbook: 'Normal execution window. Continue monitoring slippage, VaR, and post-fill drift.',
    icon: CheckCircle2,
    swatch: {
      segment: 'bg-emerald-600/75 dark:bg-emerald-400/60',
      segmentIdle: 'bg-emerald-600/20 dark:bg-emerald-400/15',
      cardActive:
        'border-emerald-600/50 dark:border-emerald-400/45 bg-emerald-50/75 dark:bg-emerald-950/25',
      cardIdle:
        'border-emerald-200/70 dark:border-emerald-800/35 bg-emerald-50/35 dark:bg-emerald-950/12 hover:border-emerald-400/55 dark:hover:border-emerald-600/45 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/22',
      iconBgActive: 'bg-emerald-700/80 dark:bg-emerald-500/30 text-white dark:text-emerald-200',
      iconBgIdle: 'bg-emerald-600/10 dark:bg-emerald-500/12 text-emerald-700/85 dark:text-emerald-300/85',
      iconText: 'text-emerald-700/85 dark:text-emerald-300/85',
      titleText: 'text-emerald-950 dark:text-emerald-50',
      accentText: 'text-emerald-700/90 dark:text-emerald-300/85',
      ring: 'ring-1 ring-emerald-500/45 dark:ring-emerald-400/40',
      detailSurface:
        'border-emerald-300/65 dark:border-emerald-700/40 bg-emerald-50/55 dark:bg-emerald-950/20',
      button:
        'bg-emerald-700/85 hover:bg-emerald-700 dark:bg-emerald-700/70 dark:hover:bg-emerald-600/80 text-white border border-emerald-700/45',
    },
  },
  {
    id: 'APPROVE_WITH_RESTRICTIONS',
    index: '02',
    title: 'Bounded Approve',
    shortCode: 'APPROVE_WITH_RESTRICTIONS',
    tier: 'PERMITTED',
    tierLabel: 'Permitted',
    summary: 'Paper/Shadow bounds or OOS limits active',
    grantAllowed: true,
    triggers: [
      'Pipeline passes while executionMode is not LIVE',
      'OOS calibration sample count below 30',
      'MCDE sweep trap caution or absorption alert raised',
    ],
    systemResponse: [
      'Issues authorization grant tagged with restriction list',
      'Confines order routing to Paper/Shadow research envelope',
    ],
    playbook: 'Safe for paper validation. Gather 30+ clean OOS samples before requesting promotion.',
    icon: ShieldCheck,
    swatch: {
      segment: 'bg-sky-600/75 dark:bg-sky-400/60',
      segmentIdle: 'bg-sky-600/20 dark:bg-sky-400/15',
      cardActive:
        'border-sky-600/50 dark:border-sky-400/45 bg-sky-50/75 dark:bg-sky-950/25',
      cardIdle:
        'border-sky-200/70 dark:border-sky-800/35 bg-sky-50/35 dark:bg-sky-950/12 hover:border-sky-400/55 dark:hover:border-sky-600/45 hover:bg-sky-50/70 dark:hover:bg-sky-950/22',
      iconBgActive: 'bg-sky-700/80 dark:bg-sky-500/30 text-white dark:text-sky-200',
      iconBgIdle: 'bg-sky-600/10 dark:bg-sky-500/12 text-sky-700/85 dark:text-sky-300/85',
      iconText: 'text-sky-700/85 dark:text-sky-300/85',
      titleText: 'text-sky-950 dark:text-sky-50',
      accentText: 'text-sky-700/90 dark:text-sky-300/85',
      ring: 'ring-1 ring-sky-500/45 dark:ring-sky-400/40',
      detailSurface:
        'border-sky-300/65 dark:border-sky-700/40 bg-sky-50/55 dark:bg-sky-950/20',
      button:
        'bg-sky-700/85 hover:bg-sky-700 dark:bg-sky-700/70 dark:hover:bg-sky-600/80 text-white border border-sky-700/45',
    },
  },
  {
    id: 'WAIT',
    index: '03',
    title: 'Wait / Hold',
    shortCode: 'WAIT',
    tier: 'CAUTION',
    tierLabel: 'Caution & Hold',
    summary: 'Hold non-reducing entries until clear window',
    grantAllowed: false,
    triggers: [
      'RG-04 scheduled macro blackout window is active',
      'Market data freshness check failed or feed stale',
      'MCDE OHLCV bar quarantined pending recovery',
    ],
    systemResponse: [
      'Holds new risk-increasing entries in queue',
      'Allows existing risk-reducing exits and stops',
    ],
    playbook: 'Wait for clean bar sync or blackout window expiry, then refresh calendar posture.',
    icon: Clock,
    swatch: NEUTRAL_SWATCH,
  },
  {
    id: 'RESTRICT',
    index: '04',
    title: 'Restrict Size',
    shortCode: 'RESTRICT',
    tier: 'CAUTION',
    tierLabel: 'Caution & Hold',
    summary: 'Size or horizon throttled by friction/vol',
    grantAllowed: false,
    triggers: [
      'Fees & slippage check exceeded allowed cost ratio',
      'Active volatility shock during friction check',
    ],
    systemResponse: [
      'Blocks oversized ticket until notional or TF adjusted',
      'Recommends reducing size or moving to higher timeframe',
    ],
    playbook: 'Inspect Risk Limits, tighten notional caps, or wait for spreads to normalize.',
    icon: Gauge,
    swatch: NEUTRAL_SWATCH,
  },
  {
    id: 'REASSESS',
    index: '05',
    title: 'Reassess Vol',
    shortCode: 'REASSESS',
    tier: 'CAUTION',
    tierLabel: 'Caution & Hold',
    summary: 'Volatility shock requires fresh evaluation',
    grantAllowed: false,
    triggers: [
      'Pipeline authorized but volatility shock flag is active',
      'Regime shift warrants updated sizing assumptions',
    ],
    systemResponse: [
      'Withholds authorization grant until re-evaluated',
      'Preserves restriction diagnostics for operator review',
    ],
    playbook: 'Run a stress scenario in the Risk Desk and verify portfolio VaR before retrying.',
    icon: Activity,
    swatch: NEUTRAL_SWATCH,
  },
  {
    id: 'REJECT',
    index: '06',
    title: 'Reject Order',
    shortCode: 'REJECT',
    tier: 'PROTECTIVE',
    tierLabel: 'Protective Blocks',
    summary: 'Trade vetoed by deterministic risk gate',
    grantAllowed: false,
    triggers: [
      'Failed Risk Guardian step not handled by WAIT/SUSPEND/RESTRICT',
      'Policy veto, concentration limit, or ticket cap breached',
    ],
    systemResponse: [
      'Writes immutable entry to RISK_REJECTIONS ledger',
      'Returns explicit failing step and reason to caller',
    ],
    playbook: 'Inspect the Rejections Audit table to review the exact step that blocked the ticket.',
    icon: Ban,
    swatch: NEUTRAL_SWATCH,
  },
  {
    id: 'SUSPEND',
    index: '07',
    title: 'Suspend Venue',
    shortCode: 'SUSPEND',
    tier: 'PROTECTIVE',
    tierLabel: 'Protective Blocks',
    summary: 'Venue or strategy paused until reconciled',
    grantAllowed: false,
    triggers: [
      'EXCHANGE_HEALTH_AND_ORDER_FILTERS check failed',
      'Broker connectivity or venue filter mismatch detected',
    ],
    systemResponse: [
      'Suspends routing to affected venue until reconciled',
      'Preserves audit trail for venue health investigation',
    ],
    playbook: 'Check Broker & Venue health pillars and clear mismatches before resuming routing.',
    icon: PauseOctagon,
    swatch: NEUTRAL_SWATCH,
  },
  {
    id: 'HALT',
    index: '08',
    title: 'Emergency Halt',
    shortCode: 'HALT',
    tier: 'PROTECTIVE',
    tierLabel: 'Protective Blocks',
    summary: 'Hard kill switch or daily drawdown stop',
    grantAllowed: false,
    triggers: [
      'Global Kill Switch manually or automatically engaged',
      'Daily drawdown hard stop limit breached',
    ],
    systemResponse: [
      'Blocks all new risk across automated and assisted desks',
      'Requires operator recovery reconciliation to reset',
    ],
    playbook: 'Verify open positions and drawdown ledger before executing Kill Switch reset.',
    icon: OctagonX,
    swatch: NEUTRAL_SWATCH,
  },
];

const SPEC_MAP: Record<RgDecisionOutcome8, Rg08DecisionSpec> = RG08_SPECS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<RgDecisionOutcome8, Rg08DecisionSpec>
);

interface SimulatorState {
  killSwitchActive: boolean;
  dailyLossBreached: boolean;
  macroBlackoutActive: boolean;
  volatilityShockActive: boolean;
  executionMode: 'PAPER' | 'SHADOW' | 'ASSISTED' | 'LIVE';
  calibrationSampleCount: number;
  failedStep: AuthorizationStepId | 'NONE';
}

export interface Rg08DecisionTaxonomyPanelProps {
  killSwitchActive: boolean;
  dailyLossBreached: boolean;
  activeBlackoutsCount: number;
  authCount?: number;
  rejectionCount?: number;
  onToggleKillSwitch?: (action: 'TRIGGER' | 'RESET', reason?: string) => void;
  onNavigateToExecution?: () => void;
  onRefreshAudit?: () => void;
  onOpenAddEvent?: () => void;
}

const scrollToSection = (id: string) => {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

export const Rg08DecisionTaxonomyPanel: React.FC<Rg08DecisionTaxonomyPanelProps> = ({
  killSwitchActive,
  dailyLossBreached,
  activeBlackoutsCount,
  authCount,
  rejectionCount,
  onToggleKillSwitch,
  onNavigateToExecution,
  onRefreshAudit,
  onOpenAddEvent,
}) => {
  const [tierFilter, setTierFilter] = useState<'ALL' | DecisionTier>('ALL');
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmingHalt, setConfirmingHalt] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);
  const [simState, setSimState] = useState<SimulatorState>({
    killSwitchActive,
    dailyLossBreached,
    macroBlackoutActive: activeBlackoutsCount > 0,
    volatilityShockActive: false,
    executionMode: 'PAPER',
    calibrationSampleCount: 18,
    failedStep: 'NONE',
  });

  const liveResult = useMemo(
    () =>
      classifyRiskGuardianDecision8({
        authorized: !killSwitchActive && !dailyLossBreached,
        killSwitchActive,
        dailyLossBreached,
        executionMode: 'PAPER',
        macroBlackoutActive: activeBlackoutsCount > 0,
        calibrationSampleCount: 18,
      }),
    [killSwitchActive, dailyLossBreached, activeBlackoutsCount]
  );

  const simResult = useMemo(
    () =>
      classifyRiskGuardianDecision8({
        authorized:
          !simState.killSwitchActive &&
          !simState.dailyLossBreached &&
          simState.failedStep === 'NONE',
        killSwitchActive: simState.killSwitchActive,
        dailyLossBreached: simState.dailyLossBreached,
        failedStep: simState.failedStep === 'NONE' ? undefined : simState.failedStep,
        executionMode: simState.executionMode,
        macroBlackoutActive: simState.macroBlackoutActive,
        volatilityShockActive: simState.volatilityShockActive,
        calibrationSampleCount: simState.calibrationSampleCount,
      }),
    [simState]
  );

  const activeResult = simulatorOpen ? simResult : liveResult;
  const activeOutcome = activeResult.outcome;
  const [selectedOutcome, setSelectedOutcome] = useState<RgDecisionOutcome8 | null>(null);
  const inspectedOutcome = selectedOutcome ?? activeOutcome;
  const inspectedSpec = SPEC_MAP[inspectedOutcome];
  const activeSpec = SPEC_MAP[activeOutcome];

  const resetSimToLive = () => {
    setSimState({
      killSwitchActive,
      dailyLossBreached,
      macroBlackoutActive: activeBlackoutsCount > 0,
      volatilityShockActive: false,
      executionMode: 'PAPER',
      calibrationSampleCount: 18,
      failedStep: 'NONE',
    });
    setSelectedOutcome(null);
  };

  const applyPreset = (
    preset: 'CLEAR' | 'BLACKOUT' | 'FRICTION_THROTTLE' | 'VOL_SHOCK' | 'STALE_FEED' | 'VENUE_HALT' | 'BREACH'
  ) => {
    setSelectedOutcome(null);
    if (preset === 'CLEAR') {
      setSimState({
        killSwitchActive: false,
        dailyLossBreached: false,
        macroBlackoutActive: false,
        volatilityShockActive: false,
        executionMode: 'LIVE',
        calibrationSampleCount: 45,
        failedStep: 'NONE',
      });
    } else if (preset === 'BLACKOUT') {
      setSimState({
        killSwitchActive: false,
        dailyLossBreached: false,
        macroBlackoutActive: true,
        volatilityShockActive: false,
        executionMode: 'PAPER',
        calibrationSampleCount: 18,
        failedStep: 'NONE',
      });
    } else if (preset === 'FRICTION_THROTTLE') {
      setSimState({
        killSwitchActive: false,
        dailyLossBreached: false,
        macroBlackoutActive: false,
        volatilityShockActive: true,
        executionMode: 'LIVE',
        calibrationSampleCount: 42,
        failedStep: 'FEES_AND_SLIPPAGE_CHECK',
      });
    } else if (preset === 'VOL_SHOCK') {
      setSimState({
        killSwitchActive: false,
        dailyLossBreached: false,
        macroBlackoutActive: false,
        volatilityShockActive: true,
        executionMode: 'LIVE',
        calibrationSampleCount: 42,
        failedStep: 'NONE',
      });
    } else if (preset === 'STALE_FEED') {
      setSimState({
        killSwitchActive: false,
        dailyLossBreached: false,
        macroBlackoutActive: false,
        volatilityShockActive: false,
        executionMode: 'PAPER',
        calibrationSampleCount: 18,
        failedStep: 'MARKET_DATA_FRESHNESS',
      });
    } else if (preset === 'VENUE_HALT') {
      setSimState({
        killSwitchActive: false,
        dailyLossBreached: false,
        macroBlackoutActive: false,
        volatilityShockActive: false,
        executionMode: 'LIVE',
        calibrationSampleCount: 40,
        failedStep: 'EXCHANGE_HEALTH_AND_ORDER_FILTERS',
      });
    } else if (preset === 'BREACH') {
      setSimState({
        killSwitchActive: false,
        dailyLossBreached: true,
        macroBlackoutActive: false,
        volatilityShockActive: false,
        executionMode: 'LIVE',
        calibrationSampleCount: 40,
        failedStep: 'NONE',
      });
    }
  };

  const handleCopyCode = (code: string) => {
    try {
      void navigator.clipboard?.writeText(code);
    } catch {
      // ignore clipboard restriction in headless/sandbox environments
    }
    setCopiedCode(code);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 1500);
  };

  const groupedTiers: Array<{ tier: DecisionTier; items: Rg08DecisionSpec[] }> = (
    ['PERMITTED', 'CAUTION', 'PROTECTIVE'] as DecisionTier[]
  )
    .filter((t) => tierFilter === 'ALL' || tierFilter === t)
    .map((tier) => ({
      tier,
      items: RG08_SPECS.filter((s) => s.tier === tier),
    }));

  const renderContextAction = (spec: Rg08DecisionSpec) => {
    if (spec.id === 'APPROVE' || spec.id === 'APPROVE_WITH_RESTRICTIONS') {
      return onNavigateToExecution ? (
        <button
          type="button"
          onClick={onNavigateToExecution}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
        >
          <span>Open Execution Desk</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      ) : null;
    }

    if (spec.id === 'WAIT') {
      return (
        <button
          type="button"
          onClick={() => {
            if (onOpenAddEvent) {
              onOpenAddEvent();
            } else {
              scrollToSection('risk-event-calendar');
            }
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
        >
          <CalendarClock className="w-3.5 h-3.5" />
          <span>Schedule Blackout Window</span>
        </button>
      );
    }

    if (spec.id === 'RESTRICT') {
      return (
        <button
          type="button"
          onClick={() => scrollToSection('risk-var-envelope')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
        >
          <Gauge className="w-3.5 h-3.5" />
          <span>Review VaR &amp; Caps</span>
        </button>
      );
    }

    if (spec.id === 'REASSESS') {
      return (
        <button
          type="button"
          onClick={() => scrollToSection('risk-hourly-pnl')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Inspect Volatility &amp; Stress</span>
        </button>
      );
    }

    if (spec.id === 'REJECT') {
      return (
        <button
          type="button"
          onClick={() => {
            onRefreshAudit?.();
            scrollToSection('risk-auth-grants');
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
        >
          <Ban className="w-3.5 h-3.5" />
          <span>Open Rejections Ledger</span>
        </button>
      );
    }

    if (spec.id === 'SUSPEND') {
      return (
        <button
          type="button"
          onClick={() => scrollToSection('risk-pillars')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
        >
          <PauseOctagon className="w-3.5 h-3.5" />
          <span>Inspect Venue Pillars</span>
        </button>
      );
    }

    if (spec.id === 'HALT' && onToggleKillSwitch) {
      if (simulatorOpen) {
        return (
          <button
            type="button"
            onClick={() =>
              setSimState((s) => ({ ...s, killSwitchActive: !s.killSwitchActive }))
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
          >
            <OctagonX className="w-3.5 h-3.5" />
            <span>
              {simState.killSwitchActive ? 'Clear Sim Halt' : 'Simulate Halt'}
            </span>
          </button>
        );
      }
      if (killSwitchActive) {
        return (
          <button
            type="button"
            onClick={() => {
              onToggleKillSwitch('RESET', 'Operator reset from RG-08 Taxonomy Console');
              setConfirmingHalt(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700/85 hover:bg-emerald-700 dark:bg-emerald-700/70 dark:hover:bg-emerald-600/80 text-white border border-emerald-700/45 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Kill Switch</span>
          </button>
        );
      }
      if (confirmingHalt) {
        return (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmingHalt(false)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-600 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleKillSwitch('TRIGGER', 'Manual halt triggered from RG-08 Taxonomy Console');
                setConfirmingHalt(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
            >
              <OctagonX className="w-3.5 h-3.5" />
              <span>Confirm Emergency Halt</span>
            </button>
          </div>
        );
      }
      return (
        <button
          type="button"
          onClick={() => setConfirmingHalt(true)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${spec.swatch.button}`}
        >
          <OctagonX className="w-3.5 h-3.5" />
          <span>Engage Kill Switch</span>
        </button>
      );
    }

    return null;
  };

  return (
    <div className="border-t border-slate-300/70 dark:border-slate-700/60 pt-4 space-y-4">
      {/* Header row with active outcome, tier filters, and simulator toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg ${activeSpec.swatch.iconBgActive}`}>
              <ShieldAlert className="w-3.5 h-3.5" />
            </span>
            <h4 className="text-xs sm:text-[13px] font-bold text-[var(--text-primary)]">
              RG-08 8-Decision Risk Taxonomy Posture
            </h4>
            <span className={`text-xs font-mono font-bold ${activeSpec.swatch.accentText}`}>
              {activeOutcome}
            </span>
            {simulatorOpen && (
              <span className="text-[10px] font-mono font-semibold text-sky-700/85 dark:text-sky-300/85 uppercase tracking-wide">
                · Simulated What-If
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {activeResult.reasons.join(' · ')}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            role="tablist"
            aria-label="Filter RG-08 decisions by tier"
            className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)]"
          >
            {(
              [
                { id: 'ALL', label: 'All (8)' },
                { id: 'PERMITTED', label: 'Permitted (2)' },
                { id: 'CAUTION', label: 'Caution (3)' },
                { id: 'PROTECTIVE', label: 'Blocks (3)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={tierFilter === tab.id}
                onClick={() => setTierFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  tierFilter === tab.id
                    ? 'bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-sm font-semibold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              if (!simulatorOpen) {
                resetSimToLive();
              }
              setSimulatorOpen((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              simulatorOpen
                ? 'border-sky-500/45 bg-sky-500/12 text-sky-800 dark:text-sky-200'
                : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{simulatorOpen ? 'Close Simulator' : 'Simulate Scenario'}</span>
          </button>
        </div>
      </div>

      {/* Vibrant 8-segment escalation spectrum bar */}
      <div className="space-y-1">
        <div
          className="grid grid-cols-8 gap-1.5"
          aria-label="RG-08 8-decision escalation spectrum"
        >
          {RG08_SPECS.map((spec) => {
            const isActive = activeOutcome === spec.id;
            const isInspected = inspectedOutcome === spec.id;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => setSelectedOutcome(spec.id)}
                title={`${spec.index}. ${spec.title} (${spec.id}) — Click to inspect`}
                className={`h-2.5 rounded-full transition-all duration-200 cursor-pointer ${
                  isActive
                    ? spec.swatch.segment
                    : `${spec.swatch.segmentIdle} hover:opacity-85`
                } ${isInspected && !isActive ? 'ring-1 ring-[var(--text-primary)]/35' : ''}`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
          <span>01 Clear</span>
          <span>Escalation Spectrum (Click any segment)</span>
          <span>08 Halt</span>
        </div>
      </div>

      {/* Interactive What-If Scenario Simulator */}
      {simulatorOpen && (
        <div className="p-3.5 rounded-xl border border-slate-300/80 dark:border-slate-700/60 bg-slate-50/85 dark:bg-slate-900/65 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Sparkles className="w-3.5 h-3.5 text-sky-600/80 dark:text-sky-300/80" />
              <span>What-If Decision Simulator</span>
              <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                (Runs live Risk Guardian classifier without affecting trading state)
              </span>
            </div>
            <button
              type="button"
              onClick={resetSimToLive}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700/85 dark:text-sky-300/85 hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Sync to Live</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap text-[10.5px]">
            {(
              [
                { id: 'CLEAR', label: 'Full Approve' },
                { id: 'BLACKOUT', label: 'Macro Blackout' },
                { id: 'FRICTION_THROTTLE', label: 'Friction Throttle' },
                { id: 'VOL_SHOCK', label: 'Vol Shock' },
                { id: 'STALE_FEED', label: 'Stale Feed' },
                { id: 'VENUE_HALT', label: 'Venue Issue' },
                { id: 'BREACH', label: 'Loss Breach' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className="px-2.5 py-1 rounded-md border border-slate-300/80 dark:border-slate-700/70 bg-white/80 dark:bg-slate-800/70 text-[var(--text-primary)] hover:border-slate-400 dark:hover:border-slate-500 font-medium transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simState.killSwitchActive}
                  onChange={(e) =>
                    setSimState((s) => ({ ...s, killSwitchActive: e.target.checked }))
                  }
                  className="accent-slate-600 rounded"
                />
                <span>Kill Switch Active</span>
              </label>
              <label className="flex items-center gap-2 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simState.dailyLossBreached}
                  onChange={(e) =>
                    setSimState((s) => ({ ...s, dailyLossBreached: e.target.checked }))
                  }
                  className="accent-slate-600 rounded"
                />
                <span>Daily Loss Breached</span>
              </label>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simState.macroBlackoutActive}
                  onChange={(e) =>
                    setSimState((s) => ({ ...s, macroBlackoutActive: e.target.checked }))
                  }
                  className="accent-slate-600 rounded"
                />
                <span>Macro Blackout Active</span>
              </label>
              <label className="flex items-center gap-2 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simState.volatilityShockActive}
                  onChange={(e) =>
                    setSimState((s) => ({ ...s, volatilityShockActive: e.target.checked }))
                  }
                  className="accent-slate-600 rounded"
                />
                <span>Volatility Shock Active</span>
              </label>
            </div>

            <div className="space-y-1">
              <label className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
                Execution Mode
              </label>
              <select
                value={simState.executionMode}
                onChange={(e) =>
                  setSimState((s) => ({
                    ...s,
                    executionMode: e.target.value as SimulatorState['executionMode'],
                  }))
                }
                className="atlas-input w-full px-2 py-1 rounded-lg text-[11px] font-mono"
              >
                <option value="PAPER">PAPER</option>
                <option value="SHADOW">SHADOW</option>
                <option value="ASSISTED">ASSISTED</option>
                <option value="LIVE">LIVE</option>
              </select>
              <label className="block text-[10.5px] font-medium text-[var(--text-secondary)] pt-1">
                Failed Gate Step
              </label>
              <select
                value={simState.failedStep}
                onChange={(e) =>
                  setSimState((s) => ({
                    ...s,
                    failedStep: e.target.value as SimulatorState['failedStep'],
                  }))
                }
                className="atlas-input w-full px-2 py-1 rounded-lg text-[11px] font-mono"
              >
                <option value="NONE">None (All Pass)</option>
                <option value="MARKET_DATA_FRESHNESS">MARKET_DATA_FRESHNESS</option>
                <option value="EXCHANGE_HEALTH_AND_ORDER_FILTERS">
                  EXCHANGE_HEALTH_AND_ORDER_FILTERS
                </option>
                <option value="FEES_AND_SLIPPAGE_CHECK">FEES_AND_SLIPPAGE_CHECK</option>
                <option value="POSITION_AND_EXPOSURE_CHECK">POSITION_AND_EXPOSURE_CHECK</option>
                <option value="DAILY_LOSS_AND_DRAWDOWN_LIMITS">
                  DAILY_LOSS_AND_DRAWDOWN_LIMITS
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] font-medium text-[var(--text-secondary)]">
                <span>OOS Samples (N)</span>
                <span className="font-mono tabular-nums text-[var(--text-primary)] font-semibold">
                  {simState.calibrationSampleCount} / 30+
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                value={simState.calibrationSampleCount}
                onChange={(e) =>
                  setSimState((s) => ({
                    ...s,
                    calibrationSampleCount: Number(e.target.value),
                  }))
                }
                className="w-full accent-sky-600/80 cursor-pointer"
              />
              <p className="text-[10px] text-[var(--text-muted)]">
                Under 30 samples enforces research-only restriction.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Organized 3-tier vibrant decision grid */}
      <div className="space-y-4">
        {groupedTiers.map(({ tier, items }) => {
          const meta = TIER_META[tier];
          const gridCols =
            tier === 'PERMITTED'
              ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

          return (
            <div key={tier} className="space-y-2">
              <div
                className={`flex items-baseline justify-between gap-2 pb-1 border-b ${meta.dividerClass}`}
              >
                <span className={`text-[11px] font-bold tracking-wide ${meta.headingClass}`}>
                  {meta.label}
                </span>
                <span className="text-[10.5px] text-[var(--text-muted)] hidden sm:inline">
                  {meta.description}
                </span>
              </div>

              <div className={`grid ${gridCols} gap-2.5`}>
                {items.map((spec) => {
                  const Icon = spec.icon;
                  const isActive = activeOutcome === spec.id;
                  const isInspected = inspectedOutcome === spec.id;
                  const sessionCount =
                    spec.id === 'APPROVE_WITH_RESTRICTIONS' || spec.id === 'APPROVE'
                      ? authCount
                      : spec.id === 'REJECT'
                      ? rejectionCount
                      : undefined;

                  return (
                    <button
                      key={spec.id}
                      type="button"
                      onClick={() => {
                        setSelectedOutcome(spec.id);
                        setConfirmingHalt(false);
                      }}
                      aria-pressed={isInspected}
                      className={`group text-left p-3 rounded-xl border transition-all duration-200 cursor-pointer flex flex-col gap-2 min-w-0 ${
                        isActive ? spec.swatch.cardActive : spec.swatch.cardIdle
                      } ${isInspected ? spec.swatch.ring : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                              isActive ? spec.swatch.iconBgActive : spec.swatch.iconBgIdle
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className={`text-xs font-bold leading-tight ${spec.swatch.titleText}`}>
                                {spec.title}
                              </span>
                            </div>
                            <div className={`text-[10px] font-mono truncate ${spec.swatch.accentText} opacity-85`}>
                              {spec.index} · {spec.shortCode}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-0.5 shrink-0">
                          {isActive ? (
                            <span className={`text-[10px] font-mono font-bold uppercase tracking-wide ${spec.swatch.accentText}`}>
                              {simulatorOpen ? 'Sim' : 'Live'}
                            </span>
                          ) : typeof sessionCount === 'number' && sessionCount > 0 ? (
                            <span className={`text-[10px] font-mono font-semibold tabular-nums ${spec.swatch.accentText}`}>
                              {sessionCount}
                            </span>
                          ) : (
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">
                              {spec.grantAllowed ? 'Allow' : 'Block'}
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                        {spec.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Decision Detail Inspector & Working Controls */}
      <div
        className={`rounded-xl border p-4 space-y-3 transition-colors ${inspectedSpec.swatch.detailSurface}`}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${inspectedSpec.swatch.iconBgActive}`}>
              {React.createElement(inspectedSpec.icon, { className: 'w-4 h-4' })}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h5 className={`text-sm font-bold ${inspectedSpec.swatch.titleText}`}>
                  {inspectedSpec.index}. {inspectedSpec.title}
                </h5>
                <span className={`text-[10.5px] font-mono font-semibold ${inspectedSpec.swatch.accentText}`}>
                  {inspectedSpec.tierLabel} · {inspectedSpec.grantAllowed ? 'Grant Allowed' : 'Grant Blocked'}
                </span>
                {activeOutcome === inspectedSpec.id && (
                  <span className={`text-[10px] font-mono font-bold uppercase tracking-wide ${inspectedSpec.swatch.accentText}`}>
                    · Active {simulatorOpen ? 'Simulation' : 'Live Posture'}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {inspectedSpec.summary}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => handleCopyCode(inspectedSpec.shortCode)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]/90 text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              title={`Copy ${inspectedSpec.shortCode}`}
            >
              {copiedCode === inspectedSpec.shortCode ? (
                <>
                  <Check className="w-3 h-3 text-emerald-700/80 dark:text-emerald-300/85" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy Code</span>
                </>
              )}
            </button>

            {renderContextAction(inspectedSpec)}

            {selectedOutcome && selectedOutcome !== activeOutcome && (
              <button
                type="button"
                onClick={() => setSelectedOutcome(null)}
                title="Jump back to active posture"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/60 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]/70 text-[11px]">
          <div className="space-y-1">
            <div className={`font-semibold ${inspectedSpec.swatch.accentText}`}>Trigger Conditions</div>
            <ul className="space-y-0.5 text-[var(--text-secondary)] list-disc list-inside">
              {inspectedSpec.triggers.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div className="space-y-1">
            <div className={`font-semibold ${inspectedSpec.swatch.accentText}`}>System Response</div>
            <ul className="space-y-0.5 text-[var(--text-secondary)] list-disc list-inside">
              {inspectedSpec.systemResponse.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
          <div className="space-y-1">
            <div className={`font-semibold ${inspectedSpec.swatch.accentText}`}>Operator Playbook</div>
            <p className="text-[var(--text-secondary)] leading-relaxed">{inspectedSpec.playbook}</p>
            {activeOutcome === inspectedSpec.id && activeResult.restrictions.length > 0 && (
              <p className="text-[10.5px] font-mono text-[var(--text-muted)] pt-1">
                Active bounds: {activeResult.restrictions.join(' · ')}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
