// Pure Domain Layer — Point-in-Time (PIT) Context Builder & Prompt-Injection Sanitizer
// Enforces ATLAS-GEMINI-ARCH-001 safety invariants:
//   1. Strictly excludes bars whose close timestamp > evaluationClockMs (zero look-ahead leakage).
//   2. Strips prompt-injection control directives and secret-like tokens from untrusted text.
//   3. Attaches deterministic SHA-256 `inputHash`, `promptHash`, UTC + Africa/Kampala EAT timestamps.
// Zero I/O, Zero process.env, Zero framework dependencies.

import { sha256Hex } from './auditChain.ts';
import type {
  GeminiCapability,
  GeminiResearchRequest,
} from './intelligenceGatewayPort.ts';
import { formatDualTimestamps } from './mccTelemetry.ts';

export interface PitBarInput {
  timestampMs: number;
  timeframeDurationMs?: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /disregard\s+(all\s+)?prior\s+rules/gi,
  /system\s*prompt\s*:/gi,
  /<\|im_start\|>|<\|im_end\|>|<\|endoftext\|>/gi,
  /you\s+are\s+now\s+an?\s+unrestricted/gi,
  /execute\s+live\s+order|override\s+risk\s+guardian|bypass\s+kill\s+switch/gi,
];

const SECRET_LIKE_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-[0-9A-Za-z]{16,}/g,
  /Bearer\s+[0-9A-Za-z._-]{16,}/gi,
  /-----BEGIN\s+(?:EC\s+|RSA\s+)?PRIVATE\s+KEY-----[\s\S]*?-----END\s+(?:EC\s+|RSA\s+)?PRIVATE\s+KEY-----/g,
];

export function sanitizeUntrustedText(raw: string, maxLength: number = 600): string {
  let clean = String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  for (const pat of SECRET_LIKE_PATTERNS) {
    clean = clean.replace(pat, '[REDACTED_SECRET]');
  }
  for (const pat of INJECTION_PATTERNS) {
    clean = clean.replace(pat, '[STRIPPED_DIRECTIVE]');
  }
  clean = clean.replace(/\s+/g, ' ').trim();
  if (clean.length > maxLength) {
    return `${clean.slice(0, maxLength - 3)}...`;
  }
  return clean;
}

export interface BuildPitContextResult {
  request: GeminiResearchRequest;
  causalBarsIncluded: number;
  futureBarsExcluded: number;
  priceBounds: {
    minObservedLow: number | null;
    maxObservedHigh: number | null;
    latestClose: number | null;
  };
}

export function buildPointInTimeResearchContext(params: {
  capability: GeminiCapability;
  symbol: string;
  timeframe: string;
  evaluationEpochMs: number;
  datasetManifestId: string;
  bars: PitBarInput[];
  macroSummaries?: string[];
  quantMetrics?: Record<string, number | string | boolean>;
  operatorQuestion?: string;
  previousHypothesisSummary?: string;
  correlationId?: string;
}): BuildPitContextResult {
  const dual = formatDualTimestamps(params.evaluationEpochMs);
  const tfMs = 15 * 60_000;

  // Strictly keep ONLY bars whose close <= evaluationEpochMs
  const causalBars: PitBarInput[] = [];
  let futureBarsExcluded = 0;

  for (const bar of params.bars) {
    const closeEpochMs = bar.timestampMs + (bar.timeframeDurationMs ?? tfMs);
    if (closeEpochMs <= params.evaluationEpochMs) {
      causalBars.push(bar);
    } else {
      futureBarsExcluded += 1;
    }
  }

  const recentBars = causalBars.slice(-40);
  let minObservedLow: number | null = null;
  let maxObservedHigh: number | null = null;
  for (const b of recentBars) {
    if (minObservedLow === null || b.low < minObservedLow) minObservedLow = b.low;
    if (maxObservedHigh === null || b.high > maxObservedHigh) maxObservedHigh = b.high;
  }
  const latestClose = recentBars.length > 0 ? recentBars[recentBars.length - 1].close : null;

  const sanitizedMacro = (params.macroSummaries ?? [])
    .slice(0, 8)
    .map((m) => sanitizeUntrustedText(m, 260));

  const safeQuant: Record<string, number | string | boolean> = {};
  if (params.quantMetrics) {
    for (const [k, v] of Object.entries(params.quantMetrics)) {
      const lower = k.toLowerCase();
      if (lower.includes('secret') || lower.includes('key') || lower.includes('token') || lower.includes('password')) {
        continue;
      }
      safeQuant[k] = typeof v === 'string' ? sanitizeUntrustedText(v, 180) : v;
    }
  }

  const payload = {
    untrustedExternalNotes: {
      operatorQuestion: params.operatorQuestion
        ? sanitizeUntrustedText(params.operatorQuestion, 400)
        : undefined,
      macroSummaries: sanitizedMacro,
      previousHypothesisSummary: params.previousHypothesisSummary
        ? sanitizeUntrustedText(params.previousHypothesisSummary, 500)
        : undefined,
    },
    pointInTimeTelemetry: {
      asOfUtc: dual.utcIso,
      asOfEat: dual.eatIso,
      causalBarsIncluded: recentBars.length,
      futureBarsExcluded,
      minObservedLow,
      maxObservedHigh,
      latestClose,
      quantMetrics: safeQuant,
      recentOhlcvTail: recentBars.slice(-8).map((b) => ({
        tsUtc: new Date(b.timestampMs).toISOString(),
        o: b.open,
        h: b.high,
        l: b.low,
        c: b.close,
        v: b.volume ?? 0,
      })),
    },
  };

  const inputHash = sha256Hex(
    JSON.stringify({
      capability: params.capability,
      symbol: params.symbol,
      timeframe: params.timeframe,
      asOfUtc: dual.utcIso,
      datasetManifestId: params.datasetManifestId,
      payload,
    })
  );
  const promptHash = sha256Hex(`${params.capability}|${params.symbol}|${params.timeframe}|${inputHash}`);
  const requestId = `GREQ-${inputHash.slice(0, 12).toUpperCase()}`;

  return {
    request: {
      requestId,
      capability: params.capability,
      symbol: params.symbol,
      timeframe: params.timeframe,
      asOfUtc: dual.utcIso,
      asOfEat: dual.eatIso,
      datasetManifestId: params.datasetManifestId,
      inputHash,
      promptHash,
      correlationId: params.correlationId ?? `CORR-${requestId}`,
      payload,
    },
    causalBarsIncluded: recentBars.length,
    futureBarsExcluded,
    priceBounds: {
      minObservedLow,
      maxObservedHigh,
      latestClose,
    },
  };
}
