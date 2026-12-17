interface IpWindowCounter {
  timestamps: number[];
  burstTimestamps: number[];
  authTimestamps: number[];
  aiTimestamps: number[];
}

export interface DDoSConfig {
  windowMs: number;
  maxRequestsPerWindow: number;
  authMaxPerWindow: number;
  aiMaxPerWindow: number;
  burstWindowMs: number;
  burstThreshold: number;
}

export class DDoSProtection {
  private readonly counters = new Map<string, IpWindowCounter>();
  private blockedRequestsCount = 0;
  private readonly config: DDoSConfig;

  constructor(config?: Partial<DDoSConfig>) {
    this.config = {
      windowMs: config?.windowMs ?? 60_000,
      maxRequestsPerWindow: config?.maxRequestsPerWindow ?? 300,
      authMaxPerWindow: config?.authMaxPerWindow ?? 40,
      aiMaxPerWindow: config?.aiMaxPerWindow ?? 45,
      burstWindowMs: config?.burstWindowMs ?? 5_000,
      burstThreshold: config?.burstThreshold ?? 90,
    };
  }

  public checkAndRecord(ipAddress: string, routePath: string): {
    allowed: boolean;
    reasonCode: string;
    remaining: number;
  } {
    const normalizedPath = routePath.replace(/^\/api\/v1(?=\/|$)/, '/api');
    if (
      normalizedPath === '/api/health' ||
      normalizedPath === '/api/ready' ||
      normalizedPath === '/api/metrics'
    ) {
      return { allowed: true, reasonCode: 'EXEMPT_HEALTH_ROUTE', remaining: this.config.maxRequestsPerWindow };
    }

    const now = Date.now();
    const key = ipAddress || '127.0.0.1';
    const entry = this.counters.get(key) ?? {
      timestamps: [],
      burstTimestamps: [],
      authTimestamps: [],
      aiTimestamps: [],
    };

    const windowStart = now - this.config.windowMs;
    const burstStart = now - this.config.burstWindowMs;
    entry.timestamps = entry.timestamps.filter((t) => t > windowStart);
    entry.burstTimestamps = entry.burstTimestamps.filter((t) => t > burstStart);
    entry.authTimestamps = entry.authTimestamps.filter((t) => t > windowStart);
    entry.aiTimestamps = entry.aiTimestamps.filter((t) => t > windowStart);

    if (entry.burstTimestamps.length >= this.config.burstThreshold) {
      this.blockedRequestsCount += 1;
      this.counters.set(key, entry);
      return { allowed: false, reasonCode: 'DDOS_BURST_THRESHOLD_EXCEEDED', remaining: 0 };
    }

    if (entry.timestamps.length >= this.config.maxRequestsPerWindow) {
      this.blockedRequestsCount += 1;
      this.counters.set(key, entry);
      return { allowed: false, reasonCode: 'RATE_LIMIT_PER_IP_EXCEEDED', remaining: 0 };
    }

    if (normalizedPath.startsWith('/api/auth/')) {
      if (entry.authTimestamps.length >= this.config.authMaxPerWindow) {
        this.blockedRequestsCount += 1;
        this.counters.set(key, entry);
        return { allowed: false, reasonCode: 'RATE_LIMIT_AUTH_PER_IP_EXCEEDED', remaining: 0 };
      }
      entry.authTimestamps.push(now);
    }

    if (normalizedPath.startsWith('/api/gemini/') || normalizedPath.startsWith('/api/aaci/')) {
      if (entry.aiTimestamps.length >= this.config.aiMaxPerWindow) {
        this.blockedRequestsCount += 1;
        this.counters.set(key, entry);
        return { allowed: false, reasonCode: 'RATE_LIMIT_AI_PER_IP_EXCEEDED', remaining: 0 };
      }
      entry.aiTimestamps.push(now);
    }

    entry.timestamps.push(now);
    entry.burstTimestamps.push(now);
    this.counters.set(key, entry);

    return {
      allowed: true,
      reasonCode: 'RATE_LIMIT_OK',
      remaining: Math.max(0, this.config.maxRequestsPerWindow - entry.timestamps.length),
    };
  }

  public getStats() {
    return {
      trackedIps: this.counters.size,
      blockedRequestsCount: this.blockedRequestsCount,
      config: this.config,
    };
  }
}
