import React from 'react';
import type { CausalDecisionScorecard } from '../../domain/causalDecisionScorecard';
import type { L3ReadinessChecklist } from '../../domain/l3SupervisedLive';
import type { AutonomyLevel } from '../../domain/masGovernance';

// Clean, dual-theme inline SVG illustration diagrams bound directly to live ATLAS state.
// Zero external image dependencies, crisp at every DPI, strictly accessible text labels.

function fmtCompactUsd(n: number): string {
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

/* -------------------------------------------------------------------------- */
/* 1. Candle Anatomy & Price Action Visual Guide                              */
/* -------------------------------------------------------------------------- */
export const CandleAnatomyGuideDiagram: React.FC = () => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 text-[11px]">
      {/* Panel 1: Wick / Body / CLV Anatomy */}
      <figure className="p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.03] space-y-2">
        <figcaption className="font-semibold text-slate-800 dark:text-slate-100">
          1. Bar Anatomy
        </figcaption>
        <svg viewBox="0 0 180 86" className="w-full h-[86px]" role="img" aria-label="Candlestick wick, body, and close location anatomy diagram">
          {/* Upper Wick */}
          <line x1="54" y1="8" x2="54" y2="26" stroke="#f59e0b" strokeWidth="2.5" />
          <line x1="54" y1="16" x2="88" y2="16" stroke="#94a3b8" strokeDasharray="2 2" strokeWidth="0.9" />
          <text x="92" y="19" fill="#94a3b8" fontSize="9.5" fontFamily="ui-monospace, monospace">Upper wick</text>
          {/* Body */}
          <rect x="44" y="26" width="20" height="34" rx="2" fill="#10b981" />
          <line x1="64" y1="43" x2="88" y2="43" stroke="#94a3b8" strokeDasharray="2 2" strokeWidth="0.9" />
          <text x="92" y="40" fill="#10b981" fontSize="9.5" fontWeight="bold" fontFamily="ui-monospace, monospace">Body</text>
          <text x="92" y="51" fill="#94a3b8" fontSize="8.5" fontFamily="ui-monospace, monospace">CLV near +1</text>
          {/* Lower Wick */}
          <line x1="54" y1="60" x2="54" y2="78" stroke="#38bdf8" strokeWidth="2.5" />
          <line x1="54" y1="70" x2="88" y2="70" stroke="#94a3b8" strokeDasharray="2 2" strokeWidth="0.9" />
          <text x="92" y="73" fill="#94a3b8" fontSize="9.5" fontFamily="ui-monospace, monospace">Lower wick</text>
          {/* High/Low ticks */}
          <text x="12" y="12" fill="#64748b" fontSize="8.5" fontFamily="ui-monospace, monospace">High</text>
          <text x="14" y="80" fill="#64748b" fontSize="8.5" fontFamily="ui-monospace, monospace">Low</text>
        </svg>
        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
          Wicks show rejected extremes; body share reflects directional conviction.
        </p>
      </figure>

      {/* Panel 2: Displacement vs Doji */}
      <figure className="p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.03] space-y-2">
        <figcaption className="font-semibold text-slate-800 dark:text-slate-100">
          2. Conviction Contrast
        </figcaption>
        <svg viewBox="0 0 180 86" className="w-full h-[86px]" role="img" aria-label="Displacement candle compared with indecision doji">
          {/* Displacement Bull */}
          <line x1="40" y1="10" x2="40" y2="74" stroke="#10b981" strokeWidth="1.5" />
          <rect x="30" y="14" width="20" height="54" rx="2" fill="#10b981" />
          <text x="40" y="84" textAnchor="middle" fill="#10b981" fontSize="8.5" fontFamily="ui-monospace, monospace">Impulse</text>
          {/* Balanced */}
          <line x1="92" y1="24" x2="92" y2="62" stroke="#64748b" strokeWidth="1.3" />
          <rect x="84" y="34" width="16" height="18" rx="1.5" fill="#64748b" fillOpacity="0.45" />
          <text x="92" y="84" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="ui-monospace, monospace">Normal</text>
          {/* Doji */}
          <line x1="142" y1="16" x2="142" y2="68" stroke="#38bdf8" strokeWidth="1.3" />
          <rect x="132" y="40" width="20" height="3" rx="1" fill="#38bdf8" />
          <text x="142" y="84" textAnchor="middle" fill="#38bdf8" fontSize="8.5" fontFamily="ui-monospace, monospace">Doji</text>
        </svg>
        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
          Conviction mode spotlights large ATR-scaled impulses and fades quiet chop.
        </p>
      </figure>

      {/* Panel 3: 3-Bar Fair Value Gap (FVG) */}
      <figure className="p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.03] space-y-2">
        <figcaption className="font-semibold text-slate-800 dark:text-slate-100">
          3. Fair Value Gap (FVG)
        </figcaption>
        <svg viewBox="0 0 180 86" className="w-full h-[86px]" role="img" aria-label="Three-bar bullish fair value gap imbalance zone and consequent encroachment midpoint">
          {/* FVG Shaded Box */}
          <rect x="34" y="30" width="134" height="24" fill="#10b981" fillOpacity="0.14" stroke="#10b981" strokeOpacity="0.45" strokeDasharray="3 2" />
          <line x1="34" y1="42" x2="168" y2="42" stroke="#10b981" strokeOpacity="0.7" strokeDasharray="2 3" strokeWidth="1" />
          <text x="164" y="39" textAnchor="end" fill="#10b981" fontSize="8" fontFamily="ui-monospace, monospace">CE 50%</text>
          {/* Bar 1 */}
          <line x1="34" y1="54" x2="34" y2="76" stroke="#64748b" strokeWidth="1.3" />
          <rect x="27" y="59" width="14" height="12" rx="1" fill="#64748b" />
          {/* Bar 2 (Impulse) */}
          <line x1="68" y1="14" x2="68" y2="66" stroke="#10b981" strokeWidth="1.5" />
          <rect x="60" y="18" width="16" height="44" rx="1.5" fill="#10b981" />
          {/* Bar 3 */}
          <line x1="102" y1="10" x2="102" y2="30" stroke="#10b981" strokeWidth="1.3" />
          <rect x="95" y="14" width="14" height="12" rx="1" fill="#10b981" />
        </svg>
        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
          Gap between Bar 1 high and Bar 3 low marks fast repricing; CE is the 50% midpoint.
        </p>
      </figure>

      {/* Panel 4: Liquidity Sweep & Reclaim */}
      <figure className="p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.03] space-y-2">
        <figcaption className="font-semibold text-slate-800 dark:text-slate-100">
          4. Liquidity Sweep
        </figcaption>
        <svg viewBox="0 0 180 86" className="w-full h-[86px]" role="img" aria-label="Sell-side liquidity pool sweep and reclaim candle">
          {/* Prior SSL Pool */}
          <line x1="16" y1="56" x2="164" y2="56" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="4 3" />
          <text x="18" y="52" fill="#38bdf8" fontSize="8" fontFamily="ui-monospace, monospace">SSL pool</text>
          {/* Prior bars */}
          <line x1="48" y1="30" x2="48" y2="56" stroke="#64748b" strokeWidth="1.3" />
          <rect x="42" y="34" width="12" height="18" rx="1" fill="#64748b" fillOpacity="0.6" />
          <line x1="78" y1="34" x2="78" y2="56" stroke="#64748b" strokeWidth="1.3" />
          <rect x="72" y="40" width="12" height="14" rx="1" fill="#64748b" fillOpacity="0.6" />
          {/* Sweep bar piercing below and closing back above */}
          <line x1="114" y1="30" x2="114" y2="74" stroke="#38bdf8" strokeWidth="2" />
          <rect x="107" y="34" width="14" height="18" rx="1.5" fill="#10b981" />
          <polygon points="114,76 109,83 119,83" fill="#38bdf8" />
          <text x="128" y="70" fill="#38bdf8" fontSize="8" fontFamily="ui-monospace, monospace">Reclaim</text>
        </svg>
        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
          Price pierces a prior high/low pool, traps breakouts, and closes back inside range.
        </p>
      </figure>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Live 5-Pillar Causal Closed-Loop Intelligence Flow Diagram              */
/* -------------------------------------------------------------------------- */
export const CausalIntelligenceFlowDiagram: React.FC<{
  scorecard: CausalDecisionScorecard;
}> = ({ scorecard }) => {
  const { capitalFlow, participants, decisions, calibration } = scorecard;
  const activePolicyLabel =
    calibration.status === 'DEGRADED'
      ? '0.50x Throttle'
      : calibration.status === 'DRIFT_CAUTION'
      ? '0.75x Caution'
      : decisions.costDragPctOfGross > 25 && decisions.closedTradesCount > 0
      ? 'LIMIT Mode'
      : 'Nominal';

  const nodes = [
    {
      x: 10,
      step: '1. Capital Proxy',
      primary: capitalFlow.regimeTone.replace(/_/g, ' '),
      sub: `${capitalFlow.leaderCategory ?? '—'} leads`,
      accent: '#38bdf8',
    },
    {
      x: 174,
      step: '2. Participants',
      primary: `${participants.observedCount} tracked`,
      sub: `${participants.exhaustionVetoCount} veto · ${participants.integrityHoldCount} hold`,
      accent: '#818cf8',
    },
    {
      x: 338,
      step: '3. Attribution',
      primary: `${fmtCompactUsd(decisions.netExpectancyUsd)}/tr`,
      sub: `${decisions.closedTradesCount} fills · WR ${decisions.winRatePct.toFixed(0)}%`,
      accent: decisions.netExpectancyUsd >= 0 ? '#10b981' : '#f43f5e',
    },
    {
      x: 502,
      step: '4. Calibration',
      primary: calibration.status.replace(/_/g, ' '),
      sub: `ECE ${calibration.bestEce.toFixed(3)} · PSI ${calibration.maxPsi.toFixed(2)}`,
      accent:
        calibration.status === 'CALIBRATED'
          ? '#10b981'
          : calibration.status === 'DEGRADED'
          ? '#f43f5e'
          : '#f59e0b',
    },
    {
      x: 666,
      step: '5. Live Policy',
      primary: activePolicyLabel,
      sub: `${decisions.totalVetoes} vetoes active`,
      accent: activePolicyLabel === 'Nominal' ? '#10b981' : '#f59e0b',
    },
  ];

  return (
    <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.025] overflow-x-auto">
      <svg
        viewBox="0 0 820 112"
        className="w-full min-w-[660px] h-[112px] block"
        role="img"
        aria-label="Closed-loop five-pillar causal intelligence pipeline connecting capital flow, participant inference, post-trade attribution, calibration, and active execution policy"
      >
        <defs>
          <marker id="atlasFlowArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#64748b" />
          </marker>
          <marker id="atlasFeedbackArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#38bdf8" />
          </marker>
        </defs>

        {/* Forward Connectors */}
        {[154, 318, 482, 646].map((x1) => (
          <line
            key={x1}
            x1={x1}
            y1={42}
            x2={x1 + 18}
            y2={42}
            stroke="#64748b"
            strokeWidth="1.5"
            markerEnd="url(#atlasFlowArrow)"
          />
        ))}

        {/* Nodes */}
        {nodes.map((node) => (
          <g key={node.step}>
            <rect
              x={node.x}
              y={10}
              width={144}
              height={64}
              rx="8"
              fill="rgba(148, 163, 184, 0.08)"
              stroke="rgba(148, 163, 184, 0.32)"
              strokeWidth="1"
            />
            <line
              x1={node.x + 12}
              y1={10}
              x2={node.x + 132}
              y2={10}
              stroke={node.accent}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <text
              x={node.x + 12}
              y={29}
              fill="#94a3b8"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
            >
              {node.step}
            </text>
            <text
              x={node.x + 12}
              y={47}
              fill="currentColor"
              className="text-slate-900 dark:text-slate-100"
              fontSize="10.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {node.primary.length > 18 ? `${node.primary.slice(0, 17)}…` : node.primary}
            </text>
            <text
              x={node.x + 12}
              y={63}
              fill="#94a3b8"
              fontSize="9"
              fontFamily="ui-monospace, monospace"
            >
              {node.sub}
            </text>
          </g>
        ))}

        {/* Closed-Loop Feedback Return Arc */}
        <path
          d="M 738 74 L 738 96 L 82 96 L 82 76"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="1.25"
          strokeDasharray="4 3"
          markerEnd="url(#atlasFeedbackArrow)"
        />
        <text
          x="410"
          y="92"
          textAnchor="middle"
          fill="#38bdf8"
          fontSize="9"
          fontFamily="ui-monospace, monospace"
        >
          Closed-loop feedback into Autopilot &amp; L1 Co-Pilot (abstain negative regimes · throttle sizing · prefer LIMIT)
        </text>
      </svg>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Autonomy Escalation Ladder Diagram (L0 -> L5 + Live Safety Lock)        */
/* -------------------------------------------------------------------------- */
const TIER_NODES: Array<{ id: AutonomyLevel; short: string; label: string; isLive: boolean }> = [
  { id: 'L0_SHADOW_PAPER', short: 'L0', label: 'Shadow Paper', isLive: false },
  { id: 'L1_ASSISTED_COPILOT', short: 'L1', label: 'Co-Pilot', isLive: false },
  { id: 'L2_GUARDED_PAPER_AUTO', short: 'L2', label: 'Guarded Auto', isLive: false },
  { id: 'L3_SUPERVISED_LIVE', short: 'L3', label: 'Micro Live', isLive: true },
  { id: 'L4_BOUNDED_AUTO_LIVE', short: 'L4', label: 'Bounded Live', isLive: true },
  { id: 'L5_FULL_AUTONOMOUS', short: 'L5', label: 'Full Auto', isLive: true },
];

export const AutonomyLadderDiagram: React.FC<{
  currentLevel: AutonomyLevel;
  liveTradingLocked: boolean;
}> = ({ currentLevel, liveTradingLocked }) => {
  const activeIdx = Math.max(
    0,
    TIER_NODES.findIndex((t) => t.id === currentLevel)
  );

  return (
    <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.025] overflow-x-auto">
      <svg
        viewBox="0 0 820 96"
        className="w-full min-w-[640px] h-[96px] block"
        role="img"
        aria-label={`Autonomy ladder showing active tier ${currentLevel} separated from live tiers by human MFA and environment lock`}
      >
        {/* Connecting Baseline */}
        <line x1="65" y1="42" x2="755" y2="42" stroke="rgba(100,116,139,0.35)" strokeWidth="2" />
        {/* Completed Progress Track */}
        <line
          x1="65"
          y1="42"
          x2={65 + activeIdx * 138}
          y2="42"
          stroke="#10b981"
          strokeWidth="2.5"
        />

        {/* Hard Live Safety Firewall Divider between L2 and L3 */}
        <line
          x1="410"
          y1="10"
          x2="410"
          y2="82"
          stroke={liveTradingLocked ? '#38bdf8' : '#f59e0b'}
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <text
          x="410"
          y="92"
          textAnchor="middle"
          fill={liveTradingLocked ? '#38bdf8' : '#f59e0b'}
          fontSize="8.5"
          fontWeight="bold"
          fontFamily="ui-monospace, monospace"
        >
          {liveTradingLocked ? 'HUMAN MFA + LIVE LOCK' : 'LIVE ENV UNLOCKED'}
        </text>

        {/* Zone captions */}
        <text x="203" y="16" textAnchor="middle" fill="#10b981" fontSize="9" fontFamily="ui-monospace, monospace">
          Paper Autonomous Scope (24/7 Safe)
        </text>
        <text x="617" y="16" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="ui-monospace, monospace">
          Real Capital Scope (Dual-Control Required)
        </text>

        {TIER_NODES.map((tier, idx) => {
          const cx = 65 + idx * 138;
          const isCurrent = idx === activeIdx;
          const isPassed = idx < activeIdx;
          const stroke = isCurrent
            ? '#38bdf8'
            : isPassed
            ? '#10b981'
            : tier.isLive && liveTradingLocked
            ? '#475569'
            : '#64748b';
          const fill = isCurrent
            ? '#0284c7'
            : isPassed
            ? '#059669'
            : 'rgba(15, 23, 42, 0.45)';
          return (
            <g key={tier.id}>
              <circle cx={cx} cy={42} r={16} fill={fill} stroke={stroke} strokeWidth={isCurrent ? 2.5 : 1.5} />
              <text
                x={cx}
                y={46}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="10"
                fontWeight="bold"
                fontFamily="ui-monospace, monospace"
              >
                {tier.short}
              </text>
              <text
                x={cx}
                y={73}
                textAnchor="middle"
                fill={isCurrent ? '#38bdf8' : isPassed ? '#10b981' : '#94a3b8'}
                fontSize="9.5"
                fontWeight={isCurrent ? '700' : '500'}
                fontFamily="ui-monospace, monospace"
              >
                {tier.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. L3 Three-Stage Readiness Gate Progress Diagram                          */
/* -------------------------------------------------------------------------- */
export const L3PreflightGateDiagram: React.FC<{
  checklist: L3ReadinessChecklist;
}> = ({ checklist }) => {
  const internal = checklist.items.filter((i) => i.category === 'INTERNAL_ENGINEERING');
  const quant = checklist.items.filter((i) => i.category === 'QUANT_EVIDENCE');
  const external = checklist.items.filter((i) => i.category === 'EXTERNAL_LOCK');

  const stages = [
    {
      label: 'Internal Engineering',
      passed: internal.filter((i) => i.passed).length,
      total: Math.max(1, internal.length),
      color: '#10b981',
    },
    {
      label: 'Quant & Calibration',
      passed: quant.filter((i) => i.passed).length,
      total: Math.max(1, quant.length),
      color: '#38bdf8',
    },
    {
      label: 'External Live Locks',
      passed: external.filter((i) => i.passed).length,
      total: Math.max(1, external.length),
      color: '#f59e0b',
    },
  ];

  return (
    <div className="px-5 py-3 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.025] grid grid-cols-1 md:grid-cols-3 gap-4">
      {stages.map((stage) => {
        const pct = Math.round((stage.passed / stage.total) * 100);
        return (
          <div key={stage.label} className="space-y-1.5 font-mono tabular-nums">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-700 dark:text-slate-200 font-semibold">
                {stage.label}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {stage.passed}/{stage.total} ({pct}%)
              </span>
            </div>
            <svg
              viewBox="0 0 100 6"
              preserveAspectRatio="none"
              className="w-full h-2 rounded-full block bg-slate-300/40 dark:bg-slate-800 overflow-hidden"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${stage.label} readiness progress`}
            >
              <rect x="0" y="0" width={pct} height="6" rx="3" fill={stage.color} />
            </svg>
          </div>
        );
      })}
    </div>
  );
};
