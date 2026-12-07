// Phase 1 #6: Deterministic CSV Replay Runner (--mode REPLAY)
// Enforces dual-timestamp separation (observedAt vs receivedAt) and closed-bar filtering before evaluation.
import fs from 'fs';
import crypto from 'crypto';
import {
  evaluateTickIngestion,
  filterClosedMarketBars,
  type MarketTimeframe,
  type TimestampedBarCandidate,
} from '../src/domain/marketInfrastructure.ts';

export interface ReplayBarRow extends TimestampedBarCandidate {
  symbol: string;
  venueId: string;
  sequence: number;
}

export interface ReplaySummary {
  mode: 'REPLAY';
  symbol: string;
  timeframe: MarketTimeframe;
  asOfIso: string;
  totalRows: number;
  closedBarsCount: number;
  droppedOpenBarsCount: number;
  acceptedTicksCount: number;
  quarantinedTicksCount: number;
  reproducibilityDigest: string;
}

export function parseCsvBars(csvContent: string, defaultSymbol = 'BTC/USD', defaultVenue = 'CME_GLOBEX'): ReplayBarRow[] {
  const lines = csvContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idxOf = (name: string) => headers.indexOf(name);

  const rows: ReplayBarRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const startRaw = cols[idxOf('bar_start_ms')] ?? cols[idxOf('timestamp_ms')] ?? cols[0];
    const barStartEpochMs = Number(startRaw);
    const open = Number(cols[idxOf('open')] ?? cols[1]);
    const high = Number(cols[idxOf('high')] ?? cols[2]);
    const low = Number(cols[idxOf('low')] ?? cols[3]);
    const close = Number(cols[idxOf('close')] ?? cols[4]);
    const volume = Number(cols[idxOf('volume')] ?? cols[5] ?? '1');
    if (
      !Number.isFinite(barStartEpochMs) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }
    const observedAtIso = new Date(barStartEpochMs).toISOString();
    rows.push({
      symbol: (cols[idxOf('symbol')] || defaultSymbol).toUpperCase(),
      venueId: cols[idxOf('venue')] || defaultVenue,
      sequence: Number(cols[idxOf('sequence')] || i),
      barStartEpochMs,
      observedAtIso,
      receivedAtIso: observedAtIso,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume > 0 ? volume : 1,
    });
  }
  return rows;
}

export function runDeterministicCsvReplay(params: {
  rows: ReplayBarRow[];
  timeframe: MarketTimeframe;
  asOfEpochMs: number;
  collarBps?: number;
}): ReplaySummary {
  const { closedBars, droppedOpenBarsCount } = filterClosedMarketBars(
    params.rows,
    params.timeframe,
    params.asOfEpochMs
  );

  let acceptedTicksCount = 0;
  let quarantinedTicksCount = 0;
  let lastSeq = 0;
  let refPrice = closedBars[0]?.close ?? 0;
  const digests: string[] = [];

  for (const bar of closedBars) {
    const res = evaluateTickIngestion({
      feedId: bar.venueId,
      venueSymbol: bar.symbol,
      rawPrice: bar.close,
      rawQuantity: bar.volume,
      referencePrice: refPrice > 0 ? refPrice : bar.close,
      collarBps: params.collarBps ?? 500,
      sequence: bar.sequence,
      lastSequence: lastSeq,
      latencyMs: 5,
      maxStaleMs: 1000,
      observedAtIso: bar.observedAtIso,
      receivedAtIso: new Date(params.asOfEpochMs).toISOString(),
    });
    if (res.accepted) {
      acceptedTicksCount += 1;
      refPrice = bar.close;
      lastSeq = bar.sequence;
    } else {
      quarantinedTicksCount += 1;
    }
    digests.push(`${bar.barStartEpochMs}:${bar.close}:${res.accepted ? 'OK' : 'Q'}`);
  }

  const reproducibilityDigest = crypto
    .createHash('sha256')
    .update(`${params.timeframe}|${params.asOfEpochMs}|${digests.join('|')}`)
    .digest('hex');

  return {
    mode: 'REPLAY',
    symbol: params.rows[0]?.symbol ?? 'UNKNOWN',
    timeframe: params.timeframe,
    asOfIso: new Date(params.asOfEpochMs).toISOString(),
    totalRows: params.rows.length,
    closedBarsCount: closedBars.length,
    droppedOpenBarsCount,
    acceptedTicksCount,
    quarantinedTicksCount,
    reproducibilityDigest,
  };
}

const isCli = process.argv[1]?.endsWith('replayRunner.ts');
if (isCli) {
  const args = process.argv.slice(2);
  const flag = (name: string, fallback?: string) => {
    const idx = args.indexOf(name);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
  };
  const mode = flag('--mode', 'REPLAY');
  if (mode !== 'REPLAY') {
    console.error(`Unsupported mode '${mode}'. Use --mode REPLAY.`);
    process.exit(1);
  }
  const csvPath = flag('--csv');
  const timeframe = (flag('--timeframe', '15M') as MarketTimeframe) || '15M';
  const asOfRaw = flag('--as-of');
  const asOfEpochMs = asOfRaw ? Date.parse(asOfRaw) : Date.now();
  if (!csvPath || !fs.existsSync(csvPath)) {
    console.error('Usage: npx tsx scripts/replayRunner.ts --mode REPLAY --csv <path> [--timeframe 15M] [--as-of <iso>]');
    process.exit(1);
  }
  const rows = parseCsvBars(fs.readFileSync(csvPath, 'utf8'));
  const summary = runDeterministicCsvReplay({ rows, timeframe, asOfEpochMs });
  console.log(JSON.stringify(summary, null, 2));
}
