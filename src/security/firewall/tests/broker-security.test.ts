import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createUnifiedSecurityFirewall } from '../index.ts';
import { makeAuthAccessors } from './testHelpers.ts';

describe('USF Phase 10.4 — Broker Connection Security, SSRF Protection & WebSocket Perimeter', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('blocks SSRF targets including cloud metadata, loopback, RFC1918 private subnets, IPv6 ULA, and embedded credentials', () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const ssrfTargets = [
      'http://169.254.169.254/latest/meta-data/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'http://127.0.0.1:8080/internal-admin',
      'https://localhost:9000/secrets',
      'https://10.0.0.5/api',
      'https://172.16.10.2/api',
      'https://192.168.1.50/router',
      'https://[fc00::1]/private',
      'https://user:pass@paper-api.alpaca.markets/v2/account',
      'http://paper-api.alpaca.markets/v2/account', // plain HTTP rejected when TLS required
    ];

    for (const badUrl of ssrfTargets) {
      const verdict = usf.networkFirewall.validateOutboundUrl(badUrl, {
        requireHttps: true,
        allowConfiguredSidecarLoopback: false,
      });
      expect(verdict.allowed).toBe(false);
    }
  });

  it('permits configured FastAPI sidecar loopback ONLY when explicit flag allowConfiguredSidecarLoopback=true', () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const deniedByDefault = usf.networkFirewall.validateOutboundUrl('http://127.0.0.1:8000', {
      requireHttps: true,
      allowConfiguredSidecarLoopback: false,
    });
    expect(deniedByDefault.allowed).toBe(false);

    const allowedSidecar = usf.networkFirewall.validateOutboundUrl('http://127.0.0.1:8000/', {
      requireHttps: true,
      allowConfiguredSidecarLoopback: true,
    });
    expect(allowedSidecar.allowed).toBe(true);
    expect(allowedSidecar.normalizedUrl).toBe('http://127.0.0.1:8000');
  });

  it('enforces BrokerConnectionGuard provider allowlist, HTTPS requirement, and LIVE trading hard-lock deferral', () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const rogueProvider = usf.brokerConnectionGuard.validateConnectionRequest({
      providerId: 'UNVERIFIED_OFFSHORE_EXCHANGE',
      environment: 'PAPER',
    });
    expect(rogueProvider.allowed).toBe(false);
    expect(rogueProvider.reasonCode).toBe('UNAUTHORIZED_BROKER_PROVIDER');

    const liveBlocked = usf.brokerConnectionGuard.validateConnectionRequest({
      providerId: 'ALPACA',
      environment: 'LIVE',
      endpointUrl: 'https://api.alpaca.markets',
    });
    expect(liveBlocked.allowed).toBe(false);
    expect(liveBlocked.reasonCode).toBe('LIVE_BROKER_CONNECTION_DEFERRED_BY_HARD_LOCK');

    const validPaper = usf.brokerConnectionGuard.validateConnectionRequest({
      providerId: 'ALPACA',
      environment: 'PAPER',
      endpointUrl: 'https://paper-api.alpaca.markets',
      requireDomainAllowlist: true,
    });
    expect(validPaper.allowed).toBe(true);
  });

  it('confines database/storage paths inside ATLAS workspace directory and prevents traversal', () => {
    const storageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'usf-storage-'));
    tempDirs.push(storageRoot);
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
      storageBaseDir: storageRoot,
    });

    const traversal = usf.databaseAccessGuard.verifyPathConfinement('../../etc/passwd');
    expect(traversal.allowed).toBe(false);
    expect(traversal.reasonCode).toBe('PATH_TRAVERSAL_BLOCKED');

    const safeFile = usf.databaseAccessGuard.verifyPathConfinement(
      path.join(storageRoot, 'atlas-state.json')
    );
    expect(safeFile.allowed).toBe(true);
  });
});
