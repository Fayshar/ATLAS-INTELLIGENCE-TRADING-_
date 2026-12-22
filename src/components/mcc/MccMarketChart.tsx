import React, { useState } from 'react';
import type { Candle } from '../../types/atlas';
import type { ChartOverlayAnnotation, OverlayValidityStatus } from '../../domain/mccTelemetry';
import { MasterChartRegistry } from '../charts/MasterChartRegistry';
import { AtlasCandleChart } from '../charts/AtlasCandleChart';

interface MccChartPositionSummary {
  symbol: string;
  quantity: number;
  avgEntryPrice: number;
  markPrice: number;
  unrealizedPnlUsd: number;
}

interface MccMarketChartProps {
  symbol: string;
  timeframe: string;
  feedSource: string;
  freshness: string;
  asOfIso: string;
  candles: Candle[];
  overlays: ChartOverlayAnnotation[];
  lastPrice: number;
  decimals: number;
  openPositions?: MccChartPositionSummary[];
}

const VALIDITY_STYLES: Record<OverlayValidityStatus, string> = {
  CONFIRMED_OBSERVATION: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300',
  PROVISIONAL_CALCULATION: 'border-blue-700/60 bg-blue-950/40 text-blue-300',
  HYPOTHESIS: 'border-blue-700/60 bg-blue-950/40 text-blue-300',
};

const VALIDITY_LABEL: Record<OverlayValidityStatus, string> = {
  CONFIRMED_OBSERVATION: 'CONFIRMED',
  PROVISIONAL_CALCULATION: 'PROVISIONAL',
  HYPOTHESIS: 'HYPOTHESIS',
};

export const MccMarketChart: React.FC<MccMarketChartProps> = ({
  symbol,
  timeframe,
  feedSource,
  freshness,
  asOfIso,
  candles,
  overlays,
  lastPrice,
  decimals,
  openPositions = [],
}) => {
  const [visibleOverlayIds, setVisibleOverlayIds] = useState<Record<string, boolean>>({
    'OVL-REGIME-BAND': true,
    'OVL-STRUCTURAL-SWINGS': true,
    'OVL-LIQUIDITY-POC': true,
  });

  const toggleOverlay = (id: string) => {
    setVisibleOverlayIds((prev) => ({
      ...prev,
      [id]: prev[id] === undefined ? false : !prev[id],
    }));
  };

  const activeOverlays = overlays.filter((o) => visibleOverlayIds[o.overlayId] !== false);

  return (
    <MasterChartRegistry
      title={`${symbol} Price Action & Epistemic Overlay Canvas`}
      source={feedSource}
      timeframe={timeframe}
      version="MCC-CHART-v1.0"
      freshness={freshness}
      asOfIso={asOfIso}
      rightSlot={
        <span className="text-xs font-mono text-slate-200 tabular-nums font-semibold">
          Last: ${lastPrice.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
        </span>
      }
    >
      {/* Overlay Toggles & Epistemic Validity Badges (non-overlapping flow layout) */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {overlays.map((ov) => {
          const enabled = visibleOverlayIds[ov.overlayId] !== false;
          return (
            <button
              key={ov.overlayId}
              type="button"
              onClick={() => toggleOverlay(ov.overlayId)}
              title={ov.explanation}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                enabled
                  ? VALIDITY_STYLES[ov.validityStatus]
                  : 'atlas-glass-subnode text-slate-500'
              }`}
            >
              <span className="font-bold">[{VALIDITY_LABEL[ov.validityStatus]}]</span>
              <span>{ov.label}</span>
            </button>
          );
        })}
      </div>

      {/* Unified Purpose-Aware Candlestick Canvas with Epistemic Overlays */}
      <AtlasCandleChart
        symbol={symbol}
        timeframe={timeframe}
        candles={candles}
        decimals={decimals}
        lastPrice={lastPrice}
        variant="standard"
        externalOverlays={activeOverlays}
      />

      {/* Synchronized Open Paper Position Strip for Selected Symbol */}
      <div className="mt-2.5 px-3 py-2 border-y border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] font-mono tabular-nums flex flex-wrap items-center justify-between gap-2">
        {(() => {
          const matching = openPositions.filter((p) => p.symbol === symbol && Math.abs(p.quantity) > 0);
          if (matching.length === 0) {
            return (
              <span className="text-slate-500">
                Chart Terminal Sync ({symbol}): Flat — zero open paper lots on active instrument.
              </span>
            );
          }
          return matching.map((p) => {
            const side = p.quantity >= 0 ? 'LONG' : 'SHORT';
            return (
              <div key={p.symbol} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
                <span className="font-semibold text-blue-300">{p.symbol}</span>
                <span className={side === 'LONG' ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                  {side} {Math.abs(p.quantity)}
                </span>
                <span>Entry {p.avgEntryPrice.toFixed(Math.min(4, decimals))}</span>
                <span>Mark {p.markPrice.toFixed(Math.min(4, decimals))}</span>
                <span className={p.unrealizedPnlUsd >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                  Float {p.unrealizedPnlUsd >= 0 ? '+' : '-'}${Math.abs(p.unrealizedPnlUsd).toFixed(2)}
                </span>
              </div>
            );
          });
        })()}
      </div>
    </MasterChartRegistry>
  );
};
