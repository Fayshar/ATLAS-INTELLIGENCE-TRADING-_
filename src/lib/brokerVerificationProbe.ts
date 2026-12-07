// Runtime Broker Verification Probe Adapter (Server/Lib Layer — Executes Live HTTP Probes)
import {
  type BrokerAdapterId,
  type BrokerAdapterSession,
  type BrokerConnectionVerificationResult,
  type BrokerVerificationProbeInput,
  getBrokerVerificationUrl,
  verifyBrokerConnectionState,
} from '../domain/brokerIntegration.ts';

export async function verifyBrokerAdapterConnection(
  adapter: BrokerAdapterSession,
  options: {
    sandboxMode?: boolean;
    timeoutMs?: number;
    nowIso?: string;
    probe?: (req: {
      adapterId: BrokerAdapterId;
      endpointUrl: string;
      timeoutMs: number;
      sandboxMode: boolean;
    }) => Promise<BrokerVerificationProbeInput>;
  } = {}
): Promise<BrokerConnectionVerificationResult> {
  const sandboxMode = options.sandboxMode ?? adapter.routingTier !== 'GUARDED_LIVE_GATED';
  const timeoutMs = options.timeoutMs ?? 4500;
  const endpointUrl = getBrokerVerificationUrl(adapter.adapterId, sandboxMode);
  const nowIso = options.nowIso ?? new Date().toISOString();

  if (options.probe) {
    const probeResult = await options.probe({
      adapterId: adapter.adapterId,
      endpointUrl,
      timeoutMs,
      sandboxMode,
    });
    return verifyBrokerConnectionState(adapter, probeResult, {
      endpointUrl,
      nowIso,
      sandboxMode,
    });
  }

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpointUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const elapsed =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return verifyBrokerConnectionState(
      adapter,
      {
        ok: res.ok,
        httpStatus: res.status,
        latencyMs: Number(elapsed.toFixed(1)),
        payload,
      },
      { endpointUrl, nowIso, sandboxMode }
    );
  } catch (err) {
    const elapsed =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    const timedOut = err instanceof Error && err.name === 'AbortError';
    return verifyBrokerConnectionState(
      adapter,
      {
        ok: false,
        httpStatus: 0,
        latencyMs: Number(elapsed.toFixed(1)),
        timedOut,
        errorMessage: err instanceof Error ? err.message : 'Network verification failed',
      },
      { endpointUrl, nowIso, sandboxMode }
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyAllBrokerConnections(
  adapters: BrokerAdapterSession[],
  options: {
    targetIds?: BrokerAdapterId[];
    sandboxMode?: boolean;
    timeoutMs?: number;
    nowIso?: string;
    probe?: (req: {
      adapterId: BrokerAdapterId;
      endpointUrl: string;
      timeoutMs: number;
      sandboxMode: boolean;
    }) => Promise<BrokerVerificationProbeInput>;
  } = {}
): Promise<{
  updatedAdapters: BrokerAdapterSession[];
  results: BrokerConnectionVerificationResult[];
  summary: {
    checkedCount: number;
    verifiedCount: number;
    failedCount: number;
    verifiedIds: BrokerAdapterId[];
    failedIds: BrokerAdapterId[];
  };
}> {
  const targetSet = options.targetIds ? new Set(options.targetIds) : null;
  const results = await Promise.all(
    adapters
      .filter((a) => !targetSet || targetSet.has(a.adapterId))
      .map((a) =>
        verifyBrokerAdapterConnection(a, {
          sandboxMode: options.sandboxMode,
          timeoutMs: options.timeoutMs,
          nowIso: options.nowIso,
          probe: options.probe,
        })
      )
  );

  const resultMap = new Map(results.map((r) => [r.adapterId, r]));
  const updatedAdapters = adapters.map((a) => resultMap.get(a.adapterId)?.updatedAdapter ?? a);

  const verifiedResults = results.filter((r) => r.verified);
  const failedResults = results.filter((r) => !r.verified);

  return {
    updatedAdapters,
    results,
    summary: {
      checkedCount: results.length,
      verifiedCount: verifiedResults.length,
      failedCount: failedResults.length,
      verifiedIds: verifiedResults.map((r) => r.adapterId),
      failedIds: failedResults.map((r) => r.adapterId),
    },
  };
}
