import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  BrokerLatencyMonitor,
  type LatencyMonitorProvider,
  resolveLatencySeverity,
} from './BrokerLatencyMonitor.tsx';

describe('BrokerLatencyMonitor', () => {
  it('classifies round-trip latency SLA thresholds accurately', () => {
    expect(resolveLatencySeverity(null)).toBe('UNKNOWN');
    expect(resolveLatencySeverity(undefined)).toBe('UNKNOWN');
    expect(resolveLatencySeverity(42.5, 'CONNECTED_LIVE')).toBe('NOMINAL');
    expect(resolveLatencySeverity(150, 'CONNECTED_PAPER_SANDBOX')).toBe('ELEVATED');
    expect(resolveLatencySeverity(399.9, 'CONNECTED_PAPER_SANDBOX')).toBe('ELEVATED');
    expect(resolveLatencySeverity(400.1, 'CONNECTED_PAPER_SANDBOX')).toBe('BOTTLENECK');
    expect(resolveLatencySeverity(25, 'ERROR')).toBe('BOTTLENECK');
  });

  it('renders empty state cleanly when zero external brokers are enabled', () => {
    const probedOnly: LatencyMonitorProvider = {
      providerId: 'BINANCE',
      displayName: 'Binance Spot & Testnet',
      enabled: false,
      configured: false,
      environmentMode: 'PAPER_SANDBOX',
      endpointHost: 'testnet.binance.vision',
      connectionStatus: 'PUBLIC_PING_ONLY',
      verifiedForRouting: false,
      lastValidatedAtIso: '2026-11-18T12:00:00.000Z',
      lastLatencyMs: 64.2,
      avgLatencyMs: 64.2,
      p95LatencyMs: 64.2,
      maxLatencyMs: 64.2,
      bottleneckSeverity: 'NOMINAL',
      latencyHistory: [
        {
          timestampIso: '2026-11-18T12:00:00.000Z',
          latencyMs: 64.2,
          connectionStatus: 'PUBLIC_PING_ONLY',
          probeMode: 'PUBLIC_PING',
        },
      ],
    };

    const html = renderToStaticMarkup(
      <BrokerLatencyMonitor
        enabledProviders={[]}
        allProviders={[probedOnly]}
        onMeasureLatency={vi.fn()}
      />
    );

    expect(html).toContain('Broker Latency Monitor');
    expect(html).toContain('No External Brokers Currently Enabled');
    expect(html).toContain('View 1 Probed Venues');
  });

  it('renders fastest, slowest, mean RTT, and bottleneck callout for enabled brokers', () => {
    const enabledProviders: LatencyMonitorProvider[] = [
      {
        providerId: 'BYBIT',
        displayName: 'Bybit v5 Unified',
        enabled: true,
        configured: true,
        environmentMode: 'PAPER_SANDBOX',
        endpointHost: 'api-testnet.bybit.com',
        connectionStatus: 'CONNECTED_PAPER_SANDBOX',
        verifiedForRouting: true,
        lastValidatedAtIso: '2026-11-18T12:00:00.000Z',
        lastLatencyMs: 58.4,
        avgLatencyMs: 61.0,
        p95LatencyMs: 70.2,
        maxLatencyMs: 70.2,
        bottleneckSeverity: 'NOMINAL',
        latencyHistory: [
          {
            timestampIso: '2026-11-18T11:59:00.000Z',
            latencyMs: 63.6,
            connectionStatus: 'CONNECTED_PAPER_SANDBOX',
            probeMode: 'AUTHENTICATED',
          },
          {
            timestampIso: '2026-11-18T12:00:00.000Z',
            latencyMs: 58.4,
            connectionStatus: 'CONNECTED_PAPER_SANDBOX',
            probeMode: 'AUTHENTICATED',
          },
        ],
      },
      {
        providerId: 'METAAPI_MT5',
        displayName: 'MetaApi MT4/MT5 Bridge',
        enabled: true,
        configured: true,
        environmentMode: 'PAPER_SANDBOX',
        endpointHost: 'mt-client-api-v1.new-york.agiliumtrade.ai',
        connectionStatus: 'CONNECTED_PAPER_SANDBOX',
        verifiedForRouting: true,
        lastValidatedAtIso: '2026-11-18T12:00:00.000Z',
        lastLatencyMs: 462.8,
        avgLatencyMs: 440.2,
        p95LatencyMs: 462.8,
        maxLatencyMs: 462.8,
        bottleneckSeverity: 'BOTTLENECK',
        latencyHistory: [
          {
            timestampIso: '2026-11-18T11:59:00.000Z',
            latencyMs: 417.6,
            connectionStatus: 'CONNECTED_PAPER_SANDBOX',
            probeMode: 'AUTHENTICATED',
          },
          {
            timestampIso: '2026-11-18T12:00:00.000Z',
            latencyMs: 462.8,
            connectionStatus: 'CONNECTED_PAPER_SANDBOX',
            probeMode: 'AUTHENTICATED',
          },
        ],
      },
    ];

    const html = renderToStaticMarkup(
      <BrokerLatencyMonitor
        enabledProviders={enabledProviders}
        allProviders={enabledProviders}
        onMeasureLatency={vi.fn()}
      />
    );

    expect(html).toContain('Execution Bottleneck Identified');
    expect(html).toContain('METAAPI_MT5 (462.8ms on mt-client-api-v1.new-york.agiliumtrade.ai)');
    expect(html).toContain('58.4ms');
    expect(html).toContain('260.6 ms');
    expect(html).toContain('1 BOTTLENECK');
    expect(html).toContain('Round-Trip Response Time by Broker (ms)');
  });

  it('guards against undefined latencyHistory or null lastLatencyMs without crashing', () => {
    const partialProvider = {
      providerId: 'OKX',
      displayName: 'OKX v5',
      enabled: true,
      configured: true,
      environmentMode: 'PAPER_SANDBOX',
      endpointHost: 'www.okx.com',
      connectionStatus: 'UNVERIFIED',
      verifiedForRouting: false,
      lastValidatedAtIso: null,
      lastLatencyMs: null,
    } as LatencyMonitorProvider;

    const html = renderToStaticMarkup(
      <BrokerLatencyMonitor
        enabledProviders={[partialProvider]}
        allProviders={[partialProvider]}
        onMeasureLatency={vi.fn()}
      />
    );

    expect(html).toContain('No Round-Trip Latency Samples Recorded Yet');
  });
});
