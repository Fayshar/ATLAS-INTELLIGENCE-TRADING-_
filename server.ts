import { ChildProcess, spawn } from 'child_process';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { bootstrapAtlasBackend } from './src/bootstrap/bootstrap.ts';
import {
  autoConnectConfiguredBrokers,
  redactSecretsFromText,
} from './src/lib/brokerConfigUtility.ts';
import { attachMarketWebSocketServer } from './src/server/websocket/marketStreamServer.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

async function startFastApiSidecarIfNeeded(rootDir: string): Promise<ChildProcess | null> {
  if (process.env.ATLAS_AUTO_START_FASTAPI === 'false') {
    return null;
  }

  const venvPython = path.join(rootDir, '.venv', 'bin', 'python');
  const fastApiHost = process.env.FASTAPI_HOST || '127.0.0.1';
  const fastApiPort = process.env.FASTAPI_PORT || '8000';
  const fastApiUrl = (process.env.FASTAPI_BASE_URL || `http://${fastApiHost}:${fastApiPort}`).replace(
    /\/+$/,
    ''
  );

  // Check if FastAPI is already up (e.g. external container / docker-compose)
  try {
    const existing = await fetch(`${fastApiUrl}/api/health`, {
      signal: AbortSignal.timeout(500),
    });
    if (existing.ok) {
      console.log(`ATLAS FastAPI service already active at ${fastApiUrl}`);
      return null;
    }
  } catch {
    // Not running locally yet — spawn managed uvicorn sidecar
  }

  if (!fs.existsSync(venvPython)) {
    return null;
  }

  const child = spawn(
    venvPython,
    [
      '-m',
      'uvicorn',
      'app.main:app',
      '--app-dir',
      path.join(rootDir, 'backend'),
      '--host',
      fastApiHost,
      '--port',
      fastApiPort,
    ],
    {
      cwd: rootDir,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  child.stdout?.on('data', (chunk: Buffer) => {
    const line = chunk.toString().trim();
    if (line) console.log(`[FastAPI] ${redactSecretsFromText(line)}`);
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    const line = chunk.toString().trim();
    if (line) console.log(`[FastAPI] ${redactSecretsFromText(line)}`);
  });
  child.on('exit', (code, signal) => {
    if (code !== null && code !== 0) {
      console.warn(`[FastAPI] exited with code=${code} signal=${signal ?? 'none'}`);
    }
  });

  return child;
}

function applyOneShotCleanBootFlagIfPresent(rootDir: string): void {
  const dataDir = path.resolve(rootDir, '.atlas-data');
  const flagPath = path.resolve(dataDir, 'reset-phase2a-once.flag');
  if (!flagPath.startsWith(dataDir + path.sep) || !fs.existsSync(flagPath)) {
    return;
  }
  const statePath = path.resolve(dataDir, 'atlas-state.json');
  const archiveStatePath = path.resolve(dataDir, 'atlas-state.phase1.5-forensic-archive.json');
  const historyPath = path.resolve(dataDir, 'market-history.json');
  const archiveHistoryPath = path.resolve(dataDir, 'market-history.phase1.5-backup.json');

  if (fs.existsSync(statePath)) {
    fs.copyFileSync(statePath, archiveStatePath);
    fs.chmodSync(archiveStatePath, 0o600);
    fs.unlinkSync(statePath);
  }

  if (fs.existsSync(historyPath)) {
    fs.copyFileSync(historyPath, archiveHistoryPath);
    fs.chmodSync(archiveHistoryPath, 0o600);
    try {
      const parsed = JSON.parse(fs.readFileSync(historyPath, 'utf8')) as {
        version?: number;
        savedAtIso?: string;
        seriesBySymbol?: Record<string, Array<{ close: number }>>;
      };
      if (parsed && parsed.seriesBySymbol && typeof parsed.seriesBySymbol === 'object') {
        const cleanedSeries: Record<string, Array<{ close: number }>> = {};
        for (const [sym, bars] of Object.entries(parsed.seriesBySymbol)) {
          if (!Array.isArray(bars) || bars.length === 0) continue;
          const uniqueCloses = new Set(bars.map((b) => b.close)).size;
          if (uniqueCloses > 1) {
            cleanedSeries[sym] = bars;
          }
        }
        parsed.seriesBySymbol = cleanedSeries;
        parsed.savedAtIso = new Date().toISOString();
        fs.writeFileSync(historyPath, JSON.stringify(parsed, null, 2), {
          encoding: 'utf8',
          mode: 0o600,
        });
      }
    } catch {
      // Preserve clean fallback if market-history.json is unreadable
    }
  }

  fs.unlinkSync(flagPath);
  console.log('ATLAS Phase 2A clean boot migration applied; Phase 1.5 forensic archive preserved.');
}

async function startServer() {
  applyOneShotCleanBootFlagIfPresent(__dirname);
  const fastApiChild = await startFastApiSidecarIfNeeded(__dirname);
  const bootstrapped = bootstrapAtlasBackend({
    rootDir: __dirname,
    startBackgroundWorkers: true,
    startMarketWorkers: true,
  });
  const { app, runtime } = bootstrapped.container;
  const server = http.createServer(app);

  const wss = attachMarketWebSocketServer(server, runtime);

  const shutdown = (signal: string) => {
    if (fastApiChild && !fastApiChild.killed) {
      try {
        fastApiChild.kill('SIGTERM');
      } catch {
        // Ignore child termination errors
      }
    }
    try {
      bootstrapped.shutdown();
    } catch {
      // Ignore flush errors on exit
    }
    try {
      wss.close();
    } catch {
      // Ignore WS close errors
    }
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2500).unref();
    console.log(`ATLAS Command Centre shutting down cleanly (${signal}).`);
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'atlas-disable-hmr-websocket',
          enforce: 'post',
          transform(code: string, id: string) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in middlewareMode */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return;'
                )
                .replace(
                  'else throw new SendBeforeConnectError("invoke was called before connect");',
                  'else return undefined;'
                );
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  server.on('error', (err) => {
    console.error('ATLAS HTTP server error:', redactSecretsFromText(err));
    process.exit(1);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ATLAS Command Centre HTTP + WebSocket server listening on http://0.0.0.0:${PORT}`
    );
    if (process.env.ATLAS_AUTO_PROBE_PUBLIC_ON_BOOT !== 'false') {
      void autoConnectConfiguredBrokers({ probePublic: true })
        .then((summary) => {
          console.log(
            `ATLAS Broker Auto-Connect: ${summary.verifiedCount}/${summary.configuredCount} configured verified, ${summary.publicReachableCount} public venues reachable.`
          );
        })
        .catch((err) => {
          console.warn('ATLAS Broker Auto-Connect deferred:', redactSecretsFromText(err));
        });
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', redactSecretsFromText(err));
  process.exit(1);
});
