import React from 'react';
import { GitBranch, Play, RefreshCw } from 'lucide-react';
import type { QrlMultiYearForecastReport } from '../../domain/qrlResearchEngine';

export interface HistoricalForecastTabPanelProps {
  symbol: string;
  runningTask: string | null;
  historicalForecast: QrlMultiYearForecastReport | null;
  onRunHistoricalEventForecast: (syncRemote?: boolean) => void;
}

export const HistoricalForecastTabPanel: React.FC<HistoricalForecastTabPanelProps> = ({
  symbol,
  runningTask,
  historicalForecast,
  onRunHistoricalEventForecast: runHistoricalEventForecast,
}) => {
  return (
        <div className="space-y-5">
          <div className="atlas-glass-panel rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-emerald-400" />
                <span>
                  QRL-004 Multi-Decade Historical Study (2006–Present) &amp; Event Prediction Engine
                </span>
              </h3>
              <p className="text-xs text-slate-400 font-mono">
                Causal Markov State Transitions · 6-Feature Kernel k-NN Historical Analogs ·
                Seasonal Priors · Walk-Forward Out-of-Sample Brier Calibration
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningTask !== null}
                onClick={() => void runHistoricalEventForecast(false)}
                className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/35 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {runningTask === 'HIST2006' ? 'Computing...' : `Study ${symbol} (2006–Date)`}
                </span>
              </button>
              <button
                type="button"
                disabled={runningTask !== null}
                onClick={() => void runHistoricalEventForecast(true)}
                className="atlas-glass-subnode px-3.5 py-1.5 text-xs font-semibold text-blue-300 hover:border-blue-500/45 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Exchange Feed &amp; Re-Study</span>
              </button>
            </div>
          </div>

          {!historicalForecast ? (
            <div className="atlas-glass-panel rounded-xl p-6 text-xs text-slate-400 space-y-2">
              <div className="font-semibold text-slate-200">
                No 2006–Present Historical Study Run Yet
              </div>
              <p>
                Launch Study {symbol} (2006–Date) to analyze all closed historical daily sessions
                from 2006 through today, decompose annual macro epochs, extract declustered
                k-nearest historical twins, and compute calibrated 5D / 21D / 63D event
                probabilities.
              </p>
            </div>
          ) : (
            <>
              {/* Summary Telemetry Strip */}
              <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">Span &amp; Closed Bars Studied</span>
                  <div className="text-xl font-bold font-mono text-slate-100">
                    {historicalForecast.yearsStudiedCount} yrs ·{' '}
                    {historicalForecast.totalClosedBarsStudied.toLocaleString()} bars
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {historicalForecast.spanStartDate} → {historicalForecast.spanEndDate} ·{' '}
                    {historicalForecast.coversFrom2006 ? '2006+ Full Span' : 'Partial Span'}
                  </div>
                </div>

                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">21D Upward Event Probability</span>
                  <div
                    className={`text-xl font-bold font-mono ${
                      (historicalForecast.horizonForecasts[1]?.upwardProbabilityPct ?? 50) >= 55
                        ? 'text-emerald-400'
                        : (historicalForecast.horizonForecasts[1]?.upwardProbabilityPct ?? 50) <= 45
                        ? 'text-rose-400'
                        : 'text-blue-300'
                    }`}
                  >
                    {historicalForecast.horizonForecasts[1]?.upwardProbabilityPct ?? 0}%
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    95% Wilson CI [{historicalForecast.horizonForecasts[1]?.upwardWilsonCi95.lowerPct}%–
                    {historicalForecast.horizonForecasts[1]?.upwardWilsonCi95.upperPct}%]
                  </div>
                </div>

                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">21D &ge;5% Tail Drawdown Risk</span>
                  <div
                    className={`text-xl font-bold font-mono ${
                      (historicalForecast.horizonForecasts[1]?.tailDrawdownEvent5PctProb ?? 0) >= 35
                        ? 'text-rose-400'
                        : 'text-blue-300'
                    }`}
                  >
                    {historicalForecast.horizonForecasts[1]?.tailDrawdownEvent5PctProb ?? 0}%
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    Vol Expansion Prob:{' '}
                    {historicalForecast.horizonForecasts[1]?.volExpansionEventProb ?? 0}%
                  </div>
                </div>

                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">Walk-Forward OOS Calibration</span>
                  <div className="text-xl font-bold font-mono text-blue-300">
                    {historicalForecast.walkForwardValidation.brierScoreDirection21d !== null
                      ? `Brier ${historicalForecast.walkForwardValidation.brierScoreDirection21d}`
                      : 'Insufficient History'}
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    OOS Hit Rate:{' '}
                    {historicalForecast.walkForwardValidation.oosHitRate21dPct !== null
                      ? `${historicalForecast.walkForwardValidation.oosHitRate21dPct}%`
                      : '—'}{' '}
                    ({historicalForecast.walkForwardValidation.oosSamplesEvaluated} checkpoints)
                  </div>
                </div>
              </div>

              {/* Epistemic Provenance + Synthesis Statement + Current Signature + Markov Next-State Row */}
              <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3 text-xs font-mono">
                  <div className="text-slate-200 font-semibold">
                    {historicalForecast.symbol} · Outlook:{' '}
                    <span className="text-blue-300">
                      {historicalForecast.predictedEventOutlook.primaryDirectionalBias}
                    </span>{' '}
                    · Risk Focus:{' '}
                    <span className="text-blue-300">
                      {historicalForecast.predictedEventOutlook.dominantEventRisk}
                    </span>
                  </div>
                  <div
                    className={
                      historicalForecast.dataOrigin === 'REAL_HISTORICAL_DATASET'
                        ? 'text-emerald-400'
                        : 'text-blue-300'
                    }
                  >
                    {historicalForecast.dataOrigin} · Advisory Only (No Live Auto-Execution)
                  </div>
                </div>

                <p className="text-xs text-slate-300 font-mono leading-relaxed">
                  {historicalForecast.predictedEventOutlook.synthesisStatement}
                </p>

                <p className="text-xs text-slate-500 font-mono">
                  {historicalForecast.walkForwardValidation.honestCaveat}
                </p>

                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  <div className="p-3">
                    <div className="text-slate-500">Current State</div>
                    <div className="font-bold text-blue-300 mt-0.5">
                      {historicalForecast.currentSignature.currentState}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">20D Z-Score / RSI14</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.zScore20}σ ·{' '}
                      {historicalForecast.currentSignature.rsi14}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Vol Ratio (21/252D)</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.volRegimeRatio}x
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Kaufman ER (20D)</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.kaufmanEr20}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">60D Momentum</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.momentum60dPct}%
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">252D High DD</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.drawdownFrom252dHighPct}%
                    </div>
                  </div>
                </div>

                {/* Current State 21-Day Markov Transition Probabilities */}
                <div className="space-y-2">
                  <div className="text-xs font-mono text-slate-400">
                    Empirical 21-Day Markov Next-State Distribution (from{' '}
                    {historicalForecast.currentSignature.currentState})
                  </div>
                  <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                    {historicalForecast.markovTransition.states.map((st) => (
                      <div key={st} className="p-2.5">
                        <div className="text-slate-500">{st}</div>
                        <div className="text-sm font-bold text-slate-100 mt-0.5">
                          {historicalForecast.markovTransition.currentStateRowPct[st]}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Multi-Horizon Kernel Event Forecast Table */}
              <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
                <h4 className="text-sm font-bold text-slate-100">
                  Multi-Horizon Mathematical Event Probabilities &amp; Quantile Envelope
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono tabular-nums">
                    <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                      <tr>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Horizon</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Analogs</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Upward Prob</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">95% Wilson CI</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">p10 Tail</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">p50 Median</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">p90 Upside</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">EV %</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">&ge;5% DD Risk</th>
                        <th className="py-2.5 text-right whitespace-nowrap">Vol Exp Prob</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {historicalForecast.horizonForecasts.map((hf) => (
                        <tr key={hf.horizonDays} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 pr-4 text-slate-100 font-semibold">
                            {hf.horizonLabel}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-300">
                            {hf.kernelAnalogCount}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-blue-300 font-semibold">
                            {hf.upwardProbabilityPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-400">
                            [{hf.upwardWilsonCi95.lowerPct}%, {hf.upwardWilsonCi95.upperPct}%]
                          </td>
                          <td className="py-2.5 pr-4 text-right text-rose-400">{hf.p10ReturnPct}%</td>
                          <td
                            className={`py-2.5 pr-4 text-right font-semibold ${
                              hf.p50ReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {hf.p50ReturnPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-emerald-300">
                            {hf.p90ReturnPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-200">
                            {hf.expectedValuePct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-blue-300">
                            {hf.tailDrawdownEvent5PctProb}%
                          </td>
                          <td className="py-2.5 text-right text-slate-300">
                            {hf.volExpansionEventProb}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Top Declustered Historical Analogs (2006–Date) */}
              <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
                <h4 className="text-sm font-bold text-slate-100">
                  Top Declustered Historical Analogs (2006–Present · &ge;21-Bar Separation)
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono tabular-nums">
                    <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                      <tr>
                        <th className="py-2.5 pr-3 whitespace-nowrap">#</th>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Match Date</th>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Macro Epoch</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Similarity</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Z20 / RSI14</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">+5D</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">+21D</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">+63D</th>
                        <th className="py-2.5 text-right whitespace-nowrap">21D Max DD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {historicalForecast.topHistoricalAnalogs.map((an) => (
                        <tr key={an.analogIndex} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 pr-3 text-slate-500">{an.analogIndex}</td>
                          <td className="py-2.5 pr-4 text-slate-100 font-semibold">{an.dateUtc}</td>
                          <td className="py-2.5 pr-4 text-slate-400">{an.macroEpochLabel}</td>
                          <td className="py-2.5 pr-4 text-right text-blue-300">
                            {an.similarityPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-300">
                            {an.zScore20AtMatch}σ / {an.rsi14AtMatch}
                          </td>
                          <td
                            className={`py-2.5 pr-4 text-right ${
                              (an.forwardReturn5dPct ?? 0) >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {an.forwardReturn5dPct !== null ? `${an.forwardReturn5dPct}%` : '—'}
                          </td>
                          <td
                            className={`py-2.5 pr-4 text-right font-semibold ${
                              (an.forwardReturn21dPct ?? 0) >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {an.forwardReturn21dPct !== null ? `${an.forwardReturn21dPct}%` : '—'}
                          </td>
                          <td
                            className={`py-2.5 pr-4 text-right ${
                              (an.forwardReturn63dPct ?? 0) >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {an.forwardReturn63dPct !== null ? `${an.forwardReturn63dPct}%` : '—'}
                          </td>
                          <td className="py-2.5 text-right text-rose-400">
                            {an.forwardMaxDrawdown21dPct !== null
                              ? `${an.forwardMaxDrawdown21dPct}%`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Year-by-Year Structural Study Ledger + Monthly Seasonality */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                <div className="xl:col-span-2 atlas-glass-panel rounded-xl p-5 space-y-3">
                  <h4 className="text-sm font-bold text-slate-100">
                    Annual Macro Study Ledger ({historicalForecast.studiedYears[0]}–
                    {historicalForecast.studiedYears[historicalForecast.studiedYears.length - 1]})
                  </h4>
                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left sticky top-0 bg-slate-100/95 dark:bg-slate-950/95 backdrop-blur-sm">
                        <tr>
                          <th className="py-2.5 pr-3 whitespace-nowrap">Year</th>
                          <th className="py-2.5 pr-4 whitespace-nowrap">Macro Epoch</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Days</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Return</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Ann Vol</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Max DD</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Sharpe</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Tail &gt;2.5σ</th>
                          <th className="py-2.5 whitespace-nowrap">Dominant State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {historicalForecast.annualStudyLedger.map((yr) => (
                          <tr key={yr.year} className="hover:bg-blue-500/5 transition-colors">
                            <td className="py-2.5 pr-3 text-slate-100 font-semibold">{yr.year}</td>
                            <td className="py-2.5 pr-4 text-slate-400">{yr.macroEpochLabel}</td>
                            <td className="py-2.5 pr-3 text-right text-slate-300">
                              {yr.tradingDays}
                            </td>
                            <td
                              className={`py-2.5 pr-3 text-right font-semibold ${
                                yr.annualReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {yr.annualReturnPct}%
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-300">
                              {yr.annualizedVolPct}%
                            </td>
                            <td className="py-2.5 pr-3 text-right text-rose-400">
                              {yr.maxDrawdownPct}%
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-200">
                              {yr.sharpeRatio}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-blue-300">
                              {yr.tailShockDaysCount}
                            </td>
                            <td className="py-2.5 text-blue-300">{yr.dominantState}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
                  <h4 className="text-sm font-bold text-slate-100">
                    Monthly Seasonality (2006–Date)
                  </h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                        <tr>
                          <th className="py-2.5 pr-3 whitespace-nowrap">Month</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Yrs</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Win Rate</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Mean Ret</th>
                          <th className="py-2.5 text-right whitespace-nowrap">Mean Vol</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {historicalForecast.monthlySeasonality.map((ms) => (
                          <tr key={ms.monthIndex} className="hover:bg-blue-500/5 transition-colors">
                            <td className="py-2.5 pr-3 text-slate-100 font-semibold">
                              {ms.monthLabel}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-400">
                              {ms.yearsObserved}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-blue-300">
                              {ms.positiveWinRatePct}%
                            </td>
                            <td
                              className={`py-2.5 pr-3 text-right ${
                                ms.meanMonthlyReturnPct >= 0
                                  ? 'text-emerald-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {ms.meanMonthlyReturnPct}%
                            </td>
                            <td className="py-2.5 text-right text-slate-300">
                              {ms.meanAnnualizedVolPct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
  );
};
