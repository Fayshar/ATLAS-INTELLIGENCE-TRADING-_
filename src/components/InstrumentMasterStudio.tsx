import React, { useCallback, useEffect, useState } from 'react';
import { CanonicalInstrument } from '../types/atlas';
import { CANONICAL_INSTRUMENTS } from '../data/mockInstrumentData';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import {
  VenueFeedConnector,
  DataQualityEvent,
  NormalizedTickRecord,
  TIMESCALE_PARTITIONS,
  INITIAL_VENUE_FEEDS,
} from '../domain/marketInfrastructure';
import {
  Database,
  Layers,
  Search,
  Sparkles,
  Radio,
  ShieldAlert,
  RefreshCw,
  Power,
  AlertTriangle,
  HardDrive,
  Server,
} from 'lucide-react';

interface InstrumentMasterStudioProps {
  feeds?: VenueFeedConnector[];
  qualityEvents?: DataQualityEvent[];
  recentTicks?: NormalizedTickRecord[];
  streamStats?: {
    connectedVenues: number;
    totalVenues: number;
    ingestionRateMsgSec: number;
    dataQualityScore: number;
  };
  totalTicksNormalized?: number;
  totalTicksQuarantined?: number;
  collarBps?: number;
  onFeedAction?: (
    feedId: string,
    action: 'ENABLE' | 'DISABLE' | 'INJECT_STALE' | 'RECONNECT'
  ) => Promise<void>;
  onIngestRawTick?: (payload: {
    feedId: string;
    venueSymbol: string;
    rawPrice: number;
    rawQuantity: number;
    currencyQuote: string;
    sequence?: number;
    latencyMs?: number;
  }) => Promise<{
    success: boolean;
    quarantined?: boolean;
    reason?: string;
    event?: DataQualityEvent;
    stages?: unknown;
  }>;
  onUpdateQualityConfig?: (collarBps: number) => Promise<void>;
}

const NORMALIZATION_PRESETS = [
  {
    label: 'Binance BTCUSDT',
    payload: {
      venue: 'BINANCE_INST',
      venue_symbol: 'BTCUSDT',
      raw_price: '88640.2481',
      raw_quantity: '1.42891',
      timestamp_exchange_us: 1731398112000000,
      currency_quote: 'USDT',
    },
  },
  {
    label: 'LMAX EUR/USD',
    payload: {
      venue: 'LMAX_DIGITAL',
      venue_symbol: 'EUR/USD',
      raw_price: '1.084214',
      raw_quantity: '250000',
      timestamp_exchange_us: 1731398112400000,
      currency_quote: 'USD',
    },
  },
  {
    label: 'Nasdaq NVDA',
    payload: {
      venue: 'NASDAQ_INET',
      venue_symbol: 'NVDA',
      raw_price: '138.854',
      raw_quantity: '450',
      timestamp_exchange_us: 1731398112800000,
      currency_quote: 'USD',
    },
  },
  {
    label: 'CME Gold GCZ26',
    payload: {
      venue: 'CME_GLOBEX',
      venue_symbol: 'GCZ26',
      raw_price: '2684.52',
      raw_quantity: '3',
      timestamp_exchange_us: 1731398113100000,
      currency_quote: 'USD',
    },
  },
  {
    label: 'Kalshi Event',
    payload: {
      venue: 'KALSHI_EVENT',
      venue_symbol: 'KXFEDDEC26',
      raw_price: '0.784',
      raw_quantity: '500',
      timestamp_exchange_us: 1731398113500000,
      currency_quote: 'USD',
    },
  },
];

export const InstrumentMasterStudio: React.FC<InstrumentMasterStudioProps> = ({
  feeds = INITIAL_VENUE_FEEDS,
  qualityEvents = [],
  recentTicks = [],
  streamStats = {
    connectedVenues: 6,
    totalVenues: 6,
    ingestionRateMsgSec: 28450,
    dataQualityScore: 99.98,
  },
  totalTicksNormalized = 148920410,
  totalTicksQuarantined = 12,
  collarBps = 150,
  onFeedAction,
  onIngestRawTick,
  onUpdateQualityConfig,
}) => {
  const [selectedAssetClass, setSelectedAssetClass] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedInstrument, setSelectedInstrument] = useState<CanonicalInstrument>(
    CANONICAL_INSTRUMENTS[0]
  );
  const [activeSubTab, setActiveSubTab] = useState<
    'MASTER' | 'FEEDS_QUALITY' | 'NORMALIZATION' | 'HISTORICAL_STORE'
  >('MASTER');

  // Staged Normalization Tester State (backed by server POST /api/normalization/simulate)
  const [rawPayloadInput, setRawPayloadInput] = useState<string>(
    JSON.stringify(NORMALIZATION_PRESETS[0].payload, null, 2)
  );
  const [normalizationResult, setNormalizationResult] = useState<{
    s1: any;
    s2: any;
    s3: any;
    s4: any;
    s5: any;
  } | null>(null);
  const [normalizationError, setNormalizationError] = useState<string | null>(null);
  const [isNormalizing, setIsNormalizing] = useState<boolean>(false);

  // Quality Gate Test Harness State
  const [ingestFeedback, setIngestFeedback] = useState<string | null>(null);
  const [busyFeedId, setBusyFeedId] = useState<string | null>(null);

  // Python Data Plane Sidecar Telemetry State
  const [sidecarStatus, setSidecarStatus] = useState<{
    status: string;
    sidecarUrl?: string;
    sidecarReachable?: boolean;
    error?: string | null;
    sidecarHealth?: {
      status?: string;
      service?: string;
      redis_connected?: boolean;
      db_connected?: boolean;
      stream_length?: number;
      active_adapters?: string[];
    } | null;
    nodeRingBuffer?: {
      totalTicksNormalized?: number;
      totalTicksQuarantined?: number;
      connectedVenues?: number;
      totalVenues?: number;
    };
  } | null>(null);
  const [sidecarLoading, setSidecarLoading] = useState<boolean>(false);
  const [sidecarPolling, setSidecarPolling] = useState<boolean>(false);
  const [sidecarFeedback, setSidecarFeedback] = useState<string | null>(null);

  const loadDataPlaneStatus = useCallback(async () => {
    setSidecarLoading(true);
    try {
      const res = await fetch('/api/market/data-plane-status');
      const data = await safeParseJson<{
        status?: string;
        sidecarUrl?: string;
        sidecarReachable?: boolean;
        error?: string | null;
        sidecarHealth?: {
          status?: string;
          service?: string;
          redis_connected?: boolean;
          db_connected?: boolean;
          stream_length?: number;
          active_adapters?: string[];
        } | null;
        nodeRingBuffer?: {
          totalTicksNormalized?: number;
          totalTicksQuarantined?: number;
          connectedVenues?: number;
          totalVenues?: number;
        };
      }>(res);
      if (res.ok && data) {
        setSidecarStatus({
          ...data,
          status: data.status ?? (data.sidecarReachable ? 'ONLINE' : 'OFFLINE'),
        });
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setSidecarLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSubTab === 'FEEDS_QUALITY') {
      void loadDataPlaneStatus();
    }
  }, [activeSubTab, loadDataPlaneStatus]);

  const handlePollSidecarExternal = async () => {
    setSidecarPolling(true);
    setSidecarFeedback(null);
    try {
      const res = await authorizedFetch('/api/market/data-plane-poll', {
        method: 'POST',
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setSidecarFeedback(
          data.reason || data.error || 'Data-plane external poll skipped (sidecar offline or unauthenticated).'
        );
      } else {
        setSidecarFeedback(
          `External poll completed via ${sidecarStatus?.sidecarUrl || 'data-plane sidecar'}.`
        );
        await loadDataPlaneStatus();
      }
    } catch (err) {
      setSidecarFeedback(err instanceof Error ? err.message : 'External poll request failed.');
    } finally {
      setSidecarPolling(false);
    }
  };

  const assetClasses = ['ALL', 'CRYPTO', 'FOREX', 'EQUITY', 'PREDICTION', 'INDEX', 'COMMODITY'];

  const filteredInstruments = CANONICAL_INSTRUMENTS.filter((inst) => {
    const matchesClass =
      selectedAssetClass === 'ALL' || inst.asset_class === selectedAssetClass;
    const matchesSearch =
      inst.canonical_symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inst.display_name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesClass && matchesSearch;
  });

  const handleRunNormalization = async () => {
    setIsNormalizing(true);
    setNormalizationError(null);
    try {
      const parsed = JSON.parse(rawPayloadInput);
      const res = await authorizedFetch('/api/normalization/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const data = await safeParseJson(res);
      if (data.stages) {
        setNormalizationResult(data.stages);
      }
      if (!res.ok) {
        setNormalizationError(data.reason || 'Tick failed S4 Quality Gate.');
      }
    } catch (err) {
      setNormalizationError(
        err instanceof Error ? err.message : 'Invalid JSON payload or server unreachable.'
      );
    } finally {
      setIsNormalizing(false);
    }
  };

  const handleTriggerFeedAction = async (
    feedId: string,
    action: 'ENABLE' | 'DISABLE' | 'INJECT_STALE' | 'RECONNECT'
  ) => {
    if (!onFeedAction) return;
    setBusyFeedId(feedId);
    try {
      await onFeedAction(feedId, action);
    } finally {
      setBusyFeedId(null);
    }
  };

  const handleInjectQualityProbe = async (
    mode: 'CLEAN' | 'COLLAR_BREACH' | 'SEQUENCE_GAP' | 'STALE_LATENCY'
  ) => {
    if (!onIngestRawTick) return;
    const binanceFeed = feeds.find((f) => f.feedId === 'BINANCE_INST') ?? feeds[0];
    const baseSeq = binanceFeed?.lastSeq ?? 489201;

    let payload = {
      feedId: 'BINANCE_INST',
      venueSymbol: 'BTCUSDT',
      rawPrice: 88645.2,
      rawQuantity: 1.5,
      currencyQuote: 'USDT',
      sequence: baseSeq + 1,
      latencyMs: 12,
    };

    if (mode === 'COLLAR_BREACH') {
      payload = {
        ...payload,
        rawPrice: 97400.0,
      };
    } else if (mode === 'SEQUENCE_GAP') {
      payload = {
        ...payload,
        sequence: Math.max(1, baseSeq - 5),
      };
    } else if (mode === 'STALE_LATENCY') {
      payload = {
        ...payload,
        latencyMs: 1420,
      };
    }

    try {
      const result = await onIngestRawTick(payload);
      if (result.quarantined && result.event) {
        setIngestFeedback(
          `QUARANTINED [${result.event.ruleViolated}]: ${result.event.details}`
        );
      } else if (result.success) {
        setIngestFeedback(
          `ACCEPTED: Clean tick normalized & written to point-in-time store (seq=${payload.sequence}).`
        );
      } else {
        setIngestFeedback(
          `REJECTED: ${result.reason || 'Tick ingestion failed or requires authentication.'}`
        );
      }
    } catch (err) {
      setIngestFeedback(
        `ERROR: ${err instanceof Error ? err.message : 'Tick ingestion request failed.'}`
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex items-center justify-between flex-wrap gap-4 p-4 bg-slate-900/60 border border-slate-800 rounded-lg">
        <div>
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-slate-100">
              Market Infrastructure, Instrument Master &amp; Data Plane (P5)
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Canonical instrument registry, multi-venue feed ingestion, S4 Data Quality Gate, S1–S5 normalization, and TimescaleDB tick store.
          </p>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-950 rounded border border-slate-800 text-xs font-mono overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab('MASTER')}
            className={`px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'MASTER'
                ? 'bg-slate-800 text-cyan-300 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Instrument Master
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('FEEDS_QUALITY')}
            className={`px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'FEEDS_QUALITY'
                ? 'bg-slate-800 text-cyan-300 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Venue Feeds &amp; Quality Gate
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('NORMALIZATION')}
            className={`px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'NORMALIZATION'
                ? 'bg-slate-800 text-cyan-300 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            S1–S5 Normalization
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('HISTORICAL_STORE')}
            className={`px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'HISTORICAL_STORE'
                ? 'bg-slate-800 text-cyan-300 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Historical Store &amp; DDL
          </button>
        </div>
      </div>

      {/* Sub-Tab 1: Canonical Instrument Master */}
      {activeSubTab === 'MASTER' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-1 p-1 bg-slate-900/80 border border-slate-800 rounded-lg overflow-x-auto">
              {assetClasses.map((ac) => (
                <button
                  key={ac}
                  type="button"
                  onClick={() => setSelectedAssetClass(ac)}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    selectedAssetClass === ac
                      ? 'bg-slate-800 text-slate-100 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ac}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search canonical symbol or name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 font-mono w-64"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="text-xs font-bold font-mono text-slate-200">
                  Canonical Instruments ({filteredInstruments.length})
                </span>
                <span className="text-[10px] font-mono text-slate-500">Source of Truth</span>
              </div>

              <div className="space-y-2">
                {filteredInstruments.map((inst) => {
                  const isSelected = inst.instrument_id === selectedInstrument.instrument_id;
                  return (
                    <div
                      key={inst.instrument_id}
                      onClick={() => setSelectedInstrument(inst)}
                      className={`p-3 rounded border cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-cyan-950/40 border-cyan-500 text-slate-100 ring-1 ring-cyan-500/30'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-700 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold font-mono text-cyan-400">
                          {inst.canonical_symbol}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {inst.asset_class} · {inst.instrument_type}
                        </span>
                      </div>
                      <div className="text-xs font-medium truncate">{inst.display_name}</div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mt-2">
                        <span>Listings: {inst.listings.length} venues</span>
                        <span>Aliases: {inst.aliases.length} mapped</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-100 font-mono">
                      {selectedInstrument.canonical_symbol}
                    </h3>
                    <span className="text-[11px] font-mono font-semibold text-emerald-400">
                      · {selectedInstrument.asset_class}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {selectedInstrument.display_name}
                  </div>
                </div>

                <div className="text-xs font-mono text-slate-500 text-right">
                  <div>UUID: {selectedInstrument.instrument_id.slice(0, 13)}...</div>
                  <div>Settlement: {selectedInstrument.settlement_currency}</div>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-bold font-mono text-slate-300 block">
                  Symbology Crosswalk &amp; Aliases (instrument_alias)
                </span>
                <div className="overflow-x-auto bg-slate-950 rounded border border-slate-800">
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-800">
                        <th className="py-1.5 px-3">Type</th>
                        <th className="py-1.5 px-3">Identifier Value</th>
                        <th className="py-1.5 px-3">Issuing Source</th>
                        <th className="py-1.5 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {selectedInstrument.aliases.map((a) => (
                        <tr key={a.alias_id} className="hover:bg-slate-800/30">
                          <td className="py-1.5 px-3 text-cyan-400 font-bold">{a.id_type}</td>
                          <td className="py-1.5 px-3 text-slate-200">{a.id_value}</td>
                          <td className="py-1.5 px-3 text-slate-400">{a.source}</td>
                          <td className="py-1.5 px-3 text-emerald-400 text-[10px]">CURRENT</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedInstrument.listings.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold font-mono text-slate-300 block">
                    Venue Listings &amp; Contract Specs (listing &amp; listing_spec)
                  </span>

                  <div className="space-y-3">
                    {selectedInstrument.listings.map((l) => (
                      <div
                        key={l.listing_id}
                        className="p-3 bg-slate-950 border border-slate-800 rounded space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs font-mono border-b border-slate-800/60 pb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-200">{l.venue_name}</span>
                            <span className="text-slate-500">({l.venue_symbol})</span>
                          </div>
                          <span className="text-[10px] text-cyan-400">{l.market_type}</span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono text-slate-400 tabular-nums">
                          <div>
                            <span className="text-slate-500 text-[10px] block">Tick Size:</span>
                            <span className="text-slate-200 font-bold">{l.specs.tick_size}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] block">Multiplier:</span>
                            <span className="text-slate-200 font-bold">
                              {l.specs.contract_multiplier}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] block">Price Precision:</span>
                            <span className="text-slate-200 font-bold">
                              {l.specs.price_precision} decimals
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] block">Taker Fee:</span>
                            <span className="text-slate-200 font-bold">
                              {(l.specs.taker_fee * 10000).toFixed(1)} bps
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] block">Min Notional:</span>
                            <span className="text-slate-200 font-bold">${l.specs.min_notional}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] block">Initial Margin:</span>
                            <span className="text-slate-200 font-bold">
                              {l.specs.margin_initial
                                ? `${(l.specs.margin_initial * 100).toFixed(1)}%`
                                : 'N/A (Cash)'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] block">Maint Margin:</span>
                            <span className="text-slate-200 font-bold">
                              {l.specs.margin_maintenance
                                ? `${(l.specs.margin_maintenance * 100).toFixed(1)}%`
                                : 'N/A'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] block">Funding Interval:</span>
                            <span className="text-slate-200 font-bold">
                              {l.specs.funding_interval_h ? `${l.specs.funding_interval_h}h` : 'N/A'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedInstrument.prediction_terms && (
                <div className="p-3 bg-purple-950/20 border border-purple-800/60 rounded space-y-2 text-xs font-mono">
                  <span className="font-bold text-purple-300 block">
                    Prediction Terms (prediction_terms)
                  </span>
                  <div className="space-y-1 text-slate-300">
                    <div>
                      <span className="text-slate-500">Resolution Source:</span>{' '}
                      {selectedInstrument.prediction_terms.resolution_source}
                    </div>
                    <div>
                      <span className="text-slate-500">Resolution Criteria:</span>{' '}
                      {selectedInstrument.prediction_terms.resolution_criteria}
                    </div>
                    <div>
                      <span className="text-slate-500">Payout:</span> $
                      {selectedInstrument.prediction_terms.payout_amount.toFixed(2)}{' '}
                      {selectedInstrument.prediction_terms.payout_currency}
                    </div>
                    <div>
                      <span className="text-slate-500">Resolution At:</span>{' '}
                      {selectedInstrument.prediction_terms.resolution_at}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Venue Feed Ingestion & Data Quality Gate */}
      {activeSubTab === 'FEEDS_QUALITY' && (
        <div className="space-y-6">
          {/* Aggregate Market Ingestion KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs font-mono">
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
              <span className="text-slate-400">Connected Feeds</span>
              <div className="text-xl font-bold text-slate-100 tabular-nums">
                {streamStats.connectedVenues} / {streamStats.totalVenues}
              </div>
              <div className="text-[11px] text-emerald-400">Multi-Venue Active</div>
            </div>
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
              <span className="text-slate-400">Aggregate Ingestion Rate</span>
              <div className="text-xl font-bold text-cyan-400 tabular-nums">
                {streamStats.ingestionRateMsgSec.toLocaleString()} msg/s
              </div>
              <div className="text-[11px] text-slate-500">WS Binary + FIX/FAST</div>
            </div>
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
              <span className="text-slate-400">Data Quality Score</span>
              <div className="text-xl font-bold text-emerald-400 tabular-nums">
                {streamStats.dataQualityScore.toFixed(2)}%
              </div>
              <div className="text-[11px] text-slate-500">
                Collar ±{(collarBps / 100).toFixed(2)}% · {totalTicksQuarantined} quarantined
              </div>
            </div>
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
              <span className="text-slate-400">Normalized Ticks Stored</span>
              <div className="text-xl font-bold text-slate-100 tabular-nums">
                {totalTicksNormalized.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500">USD Point-in-Time Ledger</div>
            </div>
          </div>

          {/* Python FastAPI & Redis Streams Sidecar Integration Bar */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2.5 text-xs font-mono">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Server
                  className={`w-4 h-4 shrink-0 ${
                    sidecarStatus?.sidecarReachable ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                />
                <span className="font-bold text-slate-100">
                  Python FastAPI Data-Plane Sidecar &amp; Redis Streams
                </span>
                <span
                  className={
                    sidecarStatus?.sidecarReachable
                      ? 'text-emerald-400 font-semibold'
                      : 'text-amber-300 font-semibold'
                  }
                >
                  {sidecarStatus?.sidecarReachable
                    ? `ONLINE (${sidecarStatus.sidecarHealth?.status ?? 'NOMINAL'})`
                    : 'SIDECAR OFFLINE · NODE RING BUFFER ACTIVE'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sidecarLoading}
                  onClick={() => void loadDataPlaneStatus()}
                  className="px-2.5 py-1 rounded bg-slate-950 border border-slate-700 hover:border-cyan-500 text-slate-200 text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${sidecarLoading ? 'animate-spin' : ''}`} />
                  <span>Probe Sidecar</span>
                </button>
                <button
                  type="button"
                  disabled={sidecarPolling}
                  onClick={() => void handlePollSidecarExternal()}
                  className="px-2.5 py-1 rounded bg-cyan-950/60 border border-cyan-700 hover:bg-cyan-900/50 text-cyan-200 text-[11px] whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {sidecarPolling ? 'Polling...' : 'Poll External Feeds'}
                </button>
              </div>
            </div>

            <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400 tabular-nums">
              <span>Endpoint: {sidecarStatus?.sidecarUrl ?? 'http://127.0.0.1:8001'}</span>
              <span>
                Redis Stream:{' '}
                {sidecarStatus?.sidecarHealth?.redis_connected
                  ? `Connected (${sidecarStatus.sidecarHealth.stream_length ?? 0} entries)`
                  : 'Standby'}
              </span>
              <span>
                TimescaleDB:{' '}
                {sidecarStatus?.sidecarHealth?.db_connected ? 'Connected' : 'Node In-Memory Ledger'}
              </span>
              {sidecarStatus?.sidecarHealth?.active_adapters && (
                <span>Adapters: {sidecarStatus.sidecarHealth.active_adapters.join(', ')}</span>
              )}
              {!sidecarStatus?.sidecarReachable && sidecarStatus?.error && (
                <span className="text-slate-500">Probe: {sidecarStatus.error}</span>
              )}
            </div>

            {sidecarFeedback && (
              <div className="text-[11px] text-cyan-300 bg-slate-950 border border-slate-800 rounded px-3 py-1.5">
                {sidecarFeedback}
              </div>
            )}
          </div>

          {/* Venue Connectors Table */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  External Venue Feed Connectors &amp; Stale Watchdog
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-400">
                Toggle feed links or inject stale heartbeats to verify failover
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-800">
                    <th className="py-2 px-2">Venue</th>
                    <th className="py-2 px-2">Protocol</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2 text-right">Latency</th>
                    <th className="py-2 px-2 text-right">Throughput</th>
                    <th className="py-2 px-2 text-right">Sequence</th>
                    <th className="py-2 px-2 text-right">Quality</th>
                    <th className="py-2 px-2 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {feeds.map((feed) => (
                    <tr key={feed.feedId} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-2">
                        <div className="font-semibold text-slate-200">{feed.venueName}</div>
                        <div className="text-[10px] text-slate-500">
                          {feed.feedId} · {(feed.assetClasses ?? []).join(', ')}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-slate-300">{feed.protocol}</td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`font-semibold ${
                            feed.status === 'CONNECTED'
                              ? 'text-emerald-400'
                              : feed.status === 'DEGRADED'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {feed.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-300">
                        {feed.latencyMs.toFixed(1)} ms
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-300">
                        {feed.msgPerSec.toLocaleString()} /s
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-400">
                        #{feed.lastSeq.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-2 text-right text-emerald-400">
                        {feed.qualityScorePct.toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {feed.enabled && feed.status !== 'DISCONNECTED' ? (
                            <>
                              <button
                                type="button"
                                disabled={busyFeedId === feed.feedId}
                                onClick={() =>
                                  void handleTriggerFeedAction(feed.feedId, 'INJECT_STALE')
                                }
                                className="px-2 py-1 rounded bg-slate-950 border border-amber-800/70 text-amber-300 hover:bg-amber-950/40 text-[11px] whitespace-nowrap"
                              >
                                Inject Stale
                              </button>
                              <button
                                type="button"
                                disabled={busyFeedId === feed.feedId}
                                onClick={() =>
                                  void handleTriggerFeedAction(feed.feedId, 'DISABLE')
                                }
                                className="px-2 py-1 rounded bg-slate-950 border border-rose-800/70 text-rose-300 hover:bg-rose-950/40 text-[11px] flex items-center gap-1 whitespace-nowrap"
                              >
                                <Power className="w-3 h-3" />
                                <span>Disconnect</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busyFeedId === feed.feedId}
                              onClick={() =>
                                void handleTriggerFeedAction(feed.feedId, 'RECONNECT')
                              }
                              className="px-2 py-1 rounded bg-emerald-950/60 border border-emerald-700 text-emerald-300 hover:bg-emerald-900/50 text-[11px] flex items-center gap-1 whitespace-nowrap"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Reconnect</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Data Quality Gate & Dirty-Tick Quarantine Simulator */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  <h3 className="text-sm font-bold text-slate-100">
                    S4 Data Quality Gate &amp; Probe Injector
                  </h3>
                </div>
                <span className="text-xs font-mono text-cyan-400 tabular-nums">
                  ±{collarBps} bps
                </span>
              </div>

              <div className="space-y-2 text-xs font-mono">
                <span className="text-slate-400 block">Price Collar Ceiling (bps)</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {[50, 150, 300, 500].map((bps) => (
                    <button
                      key={bps}
                      type="button"
                      onClick={() => void onUpdateQualityConfig?.(bps)}
                      className={`py-1.5 rounded border text-xs tabular-nums transition-colors ${
                        collarBps === bps
                          ? 'bg-cyan-950/50 border-cyan-500 text-cyan-300 font-bold'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      ±{bps} bps
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 text-xs font-mono pt-2 border-t border-slate-800">
                <span className="text-slate-400 block">
                  Dispatch Test Tick Through Server S4 Quality Gate
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleInjectQualityProbe('CLEAN')}
                    className="py-2 px-3 rounded bg-emerald-950/50 border border-emerald-800 text-emerald-300 hover:bg-emerald-900/50 text-left"
                  >
                    Clean BTCUSDT Tick
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInjectQualityProbe('COLLAR_BREACH')}
                    className="py-2 px-3 rounded bg-rose-950/50 border border-rose-800 text-rose-300 hover:bg-rose-900/50 text-left"
                  >
                    Price Collar Breach (+9%)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInjectQualityProbe('SEQUENCE_GAP')}
                    className="py-2 px-3 rounded bg-amber-950/50 border border-amber-800 text-amber-300 hover:bg-amber-900/50 text-left"
                  >
                    Out-of-Order Seq Gap
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInjectQualityProbe('STALE_LATENCY')}
                    className="py-2 px-3 rounded bg-amber-950/50 border border-amber-800 text-amber-300 hover:bg-amber-900/50 text-left"
                  >
                    Stale Tick (1,420ms)
                  </button>
                </div>

                {ingestFeedback && (
                  <div
                    className={`p-2.5 rounded border text-[11px] leading-relaxed ${
                      ingestFeedback.startsWith('ACCEPTED')
                        ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                        : 'bg-rose-950/40 border-rose-800 text-rose-300'
                    }`}
                  >
                    {ingestFeedback}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  <h3 className="text-sm font-bold text-slate-100">
                    Quarantined Data Quality Events ({qualityEvents.length})
                  </h3>
                </div>
                <span className="text-xs font-mono text-slate-400">Zero Dirty Ticks Downstream</span>
              </div>

              {qualityEvents.length === 0 ? (
                <div className="p-6 text-center text-xs font-mono text-slate-500">
                  No data quality violations quarantined in current session.
                </div>
              ) : (
                <div className="space-y-2 max-h-[280px] overflow-y-auto text-xs font-mono">
                  {qualityEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-rose-400">
                          {ev.ruleViolated} · {ev.feedId} ({ev.canonicalSymbol})
                        </span>
                        <span className="text-[10px] text-slate-500 tabular-nums">
                          {new Date(ev.timestamp).toLocaleTimeString()} · {ev.actionTaken}
                        </span>
                      </div>
                      <div className="text-slate-300 text-[11px]">{ev.details}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 3: S1-S5 Normalization Tester (Server-Backed) */}
      {activeSubTab === 'NORMALIZATION' && (
        <div className="space-y-6">
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <span>Staged Normalization Pipeline Tester (S1 → S2 → S3 → S4 → S5)</span>
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Every incoming tick from external exchanges passes through the server&apos;s 5-stage staged pipeline before consumption by the Quantitative Engine, Portfolio Engine, and Risk Guardian.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-2 text-xs font-mono pt-2">
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded">
                <span className="text-cyan-400 font-bold block">S1 Symbology</span>
                <span className="text-slate-400 text-[11px]">Venue ticker → Canonical UUID</span>
              </div>
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded">
                <span className="text-indigo-400 font-bold block">S2 Scale &amp; Tick</span>
                <span className="text-slate-400 text-[11px]">Tick rounding, multiplier, precision</span>
              </div>
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded">
                <span className="text-purple-400 font-bold block">S3 UTC Time</span>
                <span className="text-slate-400 text-[11px]">Session check &amp; microsecond UTC</span>
              </div>
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded">
                <span className="text-amber-400 font-bold block">S4 Quality Gate</span>
                <span className="text-slate-400 text-[11px]">Price collars, monotonicity, stale</span>
              </div>
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded">
                <span className="text-emerald-400 font-bold block">S5 Numeraire</span>
                <span className="text-slate-400 text-[11px]">FX conversion to USD Base</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="text-xs font-bold font-mono text-slate-200">
                  Raw Native Venue Ingestion Payload
                </span>
                <span className="text-[10px] font-mono text-slate-500">JSON Wire Format</span>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                {NORMALIZATION_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setRawPayloadInput(JSON.stringify(preset.payload, null, 2));
                      setNormalizationError(null);
                    }}
                    className="px-2 py-1 bg-slate-950 border border-slate-800 hover:border-cyan-500/60 rounded text-slate-300 whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <textarea
                value={rawPayloadInput}
                onChange={(e) => setRawPayloadInput(e.target.value)}
                rows={11}
                className="w-full p-3 bg-slate-950 border border-slate-800 rounded text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500 leading-relaxed"
              />

              <button
                type="button"
                onClick={() => void handleRunNormalization()}
                disabled={isNormalizing}
                className="w-full py-2.5 px-4 text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-900 rounded transition-colors flex items-center justify-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {isNormalizing
                    ? 'Running Server S1 → S5 Pipeline...'
                    : 'Run 5-Stage Normalization Pipeline'}
                </span>
              </button>

              {normalizationError && (
                <div className="p-2.5 rounded border border-rose-800 bg-rose-950/40 text-xs font-mono text-rose-300">
                  {normalizationError}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="text-xs font-bold font-mono text-slate-200">
                  Point-in-Time Normalized Pipeline Output
                </span>
                <span
                  className={`text-xs font-mono ${
                    normalizationResult?.s4?.quality_score === 0
                      ? 'text-rose-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {normalizationResult
                    ? normalizationResult.s4.quality_score === 1
                      ? 'PIPELINE SATISFIED'
                      : 'QUARANTINED AT S4'
                    : 'Awaiting Execution'}
                </span>
              </div>

              {normalizationResult ? (
                <div className="space-y-3 text-xs font-mono tabular-nums">
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                    <span className="text-cyan-400 font-bold block">
                      STAGE 1: Symbology Resolution
                    </span>
                    <div className="text-slate-300">
                      Mapped <span className="text-amber-400">{normalizationResult.s1.venue_symbol}</span>{' '}
                      ({normalizationResult.s1.venue_id}) →{' '}
                      <span className="text-emerald-400 font-bold">
                        {normalizationResult.s1.canonical_symbol}
                      </span>{' '}
                      [{normalizationResult.s1.instrument_id.slice(0, 8)}...] ·{' '}
                      {normalizationResult.s1.resolution_status}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                    <span className="text-indigo-400 font-bold block">
                      STAGE 2: Scale, Tick and Multiplier
                    </span>
                    <div className="text-slate-300">
                      Price: ${normalizationResult.s2.scaled_price} · Qty:{' '}
                      {normalizationResult.s2.scaled_quantity} · Mult:{' '}
                      {normalizationResult.s2.contract_multiplier}x · Notional: $
                      {normalizationResult.s2.notional_quote.toLocaleString()}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                    <span className="text-purple-400 font-bold block">
                      STAGE 3: Time Alignment to UTC and Session
                    </span>
                    <div className="text-slate-300">
                      Aligned UTC: {normalizationResult.s3.aligned_utc} · Session:{' '}
                      {normalizationResult.s3.trading_session} ({normalizationResult.s3.calendar_id})
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                    <span className="text-amber-400 font-bold block">
                      STAGE 4: Quality Gate Invariants
                    </span>
                    <div
                      className={
                        normalizationResult.s4.quality_score === 1
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }
                    >
                      {normalizationResult.s4.price_collar_check} ·{' '}
                      {normalizationResult.s4.monotonic_sequence_check} ·{' '}
                      {normalizationResult.s4.stale_feed_check}
                    </div>
                  </div>

                  <div className="p-3 bg-emerald-950/30 border border-emerald-800/80 rounded space-y-1">
                    <span className="text-emerald-400 font-bold block">
                      STAGE 5: Base Numeraire (USD) Point-in-Time Store
                    </span>
                    <div className="text-slate-200">
                      USD Final Price:{' '}
                      <span className="font-bold text-emerald-300">
                        ${normalizationResult.s5.final_normalized_price_usd}
                      </span>{' '}
                      · Total USD Notional: $
                      {normalizationResult.s5.final_notional_usd.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-slate-400 pt-1 border-t border-emerald-900/40">
                      Stored: {String(normalizationResult.s5.point_in_time_stored)} · Table:{' '}
                      {normalizationResult.s5.point_in_time_table}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-slate-500 font-mono space-y-2">
                  <Layers className="w-8 h-8 text-slate-700 mx-auto" />
                  <div>
                    Select a venue preset and click &quot;Run 5-Stage Normalization Pipeline&quot; to test the live server pipeline.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 4: Historical Point-in-Time Tick Store & Canonical DDL */}
      {activeSubTab === 'HISTORICAL_STORE' && (
        <div className="space-y-6">
          {/* TimescaleDB Partitions */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  TimescaleDB Hypertable Partitions &amp; ZSTD Compression
                </h3>
              </div>
              <span className="text-xs font-mono text-emerald-400">PostgreSQL 16 + TimescaleDB 2.15</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-800">
                    <th className="py-2 px-2">Chunk Partition</th>
                    <th className="py-2 px-2">Hypertable</th>
                    <th className="py-2 px-2">Time Range</th>
                    <th className="py-2 px-2 text-right">Rows</th>
                    <th className="py-2 px-2 text-right">Size (Comp / Raw)</th>
                    <th className="py-2 px-2 text-right">Compression</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {TIMESCALE_PARTITIONS.map((part) => (
                    <tr key={part.partitionName} className="hover:bg-slate-800/30">
                      <td className="py-2 px-2 text-cyan-400">{part.partitionName}</td>
                      <td className="py-2 px-2 text-slate-300">{part.hypertable}</td>
                      <td className="py-2 px-2 text-slate-400">{part.chunkRange}</td>
                      <td className="py-2 px-2 text-right text-slate-200">
                        {part.rowCount.toLocaleString()}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-300">
                        {part.compressedMb.toLocaleString()} MB / {part.uncompressedMb.toLocaleString()} MB
                      </td>
                      <td className="py-2 px-2 text-right text-emerald-400">
                        {part.compressionRatio}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Point-in-Time USD Tick Buffer */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-xs font-bold font-mono text-slate-200">
                Recent Point-in-Time Normalized Ticks (market_data.point_in_time_ticks)
              </span>
              <span className="text-xs font-mono text-slate-400">
                Latest {recentTicks.length} records
              </span>
            </div>

            <div className="overflow-x-auto max-h-[260px]">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-800">
                    <th className="py-1.5 px-2">Seq</th>
                    <th className="py-1.5 px-2">UTC Timestamp</th>
                    <th className="py-1.5 px-2">Canonical</th>
                    <th className="py-1.5 px-2">Venue</th>
                    <th className="py-1.5 px-2 text-right">USD Price</th>
                    <th className="py-1.5 px-2 text-right">Qty</th>
                    <th className="py-1.5 px-2 text-right">USD Notional</th>
                    <th className="py-1.5 px-2 text-right">Quality</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {recentTicks.slice(0, 15).map((tick, idx) => (
                    <tr key={`${tick.seq}-${idx}`} className="hover:bg-slate-800/30">
                      <td className="py-1.5 px-2 text-slate-400">#{tick.seq}</td>
                      <td className="py-1.5 px-2 text-slate-500 text-[11px]">
                        {new Date(tick.tsUtc).toLocaleTimeString()}
                      </td>
                      <td className="py-1.5 px-2 text-cyan-400 font-semibold">
                        {tick.canonicalSymbol}
                      </td>
                      <td className="py-1.5 px-2 text-slate-300">{tick.venueId}</td>
                      <td className="py-1.5 px-2 text-right text-slate-100">
                        ${tick.priceUsd.toLocaleString()}
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-300">{tick.quantity}</td>
                      <td className="py-1.5 px-2 text-right text-slate-300">
                        ${tick.notionalUsd.toLocaleString()}
                      </td>
                      <td className="py-1.5 px-2 text-right text-emerald-400">
                        {tick.qualityScore.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Canonical DDL Schema */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-xs font-bold font-mono text-slate-200">
                Canonical PostgreSQL / TimescaleDB Schema (contracts/db/schema.sql)
              </span>
              <span className="text-xs font-mono text-emerald-400">DDL Validated</span>
            </div>

            <pre className="p-4 bg-slate-950 border border-slate-800 rounded text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed max-h-[380px]">
{`CREATE TABLE instrument (
  instrument_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_symbol         TEXT UNIQUE NOT NULL,
  display_name             TEXT NOT NULL,
  asset_class              VARCHAR(20) NOT NULL CHECK (asset_class IN ('CRYPTO', 'FOREX', 'EQUITY', 'PREDICTION', 'INDEX', 'COMMODITY')),
  instrument_type          VARCHAR(20) NOT NULL CHECK (instrument_type IN ('SPOT', 'PERPETUAL', 'FUTURE', 'OPTION', 'CFD', 'ETF', 'SHARE', 'INDEX', 'BINARY', 'EVENT')),
  base_currency            CHAR(3) NULL,
  quote_currency           CHAR(3) NULL,
  settlement_currency      CHAR(3) NOT NULL,
  underlying_instrument_id UUID REFERENCES instrument(instrument_id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE market_data_point_in_time_ticks (
  ts_utc                   TIMESTAMPTZ NOT NULL,
  instrument_id            UUID NOT NULL REFERENCES instrument(instrument_id),
  venue_id                 VARCHAR(32) NOT NULL,
  seq_num                  BIGINT NOT NULL,
  normalized_price_usd     NUMERIC(18, 8) NOT NULL,
  scaled_quantity          NUMERIC(18, 8) NOT NULL,
  quality_score            NUMERIC(3, 2) NOT NULL CHECK (quality_score = 1.00),
  PRIMARY KEY (ts_utc, instrument_id, venue_id, seq_num)
);
SELECT create_hypertable('market_data_point_in_time_ticks', by_range('ts_utc', INTERVAL '7 days'));`}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
