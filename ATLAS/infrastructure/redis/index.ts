// ATLAS Infrastructure — Redis Sidecar Coordination Metadata
// Python Redis client lives in backend/app/redis_client.py (port 6379, DB 0).

export const REDIS_INFRASTRUCTURE_DESCRIPTOR = {
  clientModule: 'backend/app/redis_client.py',
  defaultHost: '127.0.0.1',
  defaultPort: 6379,
  healthProbeRoute: '/api/fastapi/ready',
  purpose: 'Epistemic cache, rate-limit coordination, and outbox telemetry metrics when Docker sidecar is enabled.',
} as const;
