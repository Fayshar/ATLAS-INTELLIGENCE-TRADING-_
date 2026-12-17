export interface IpReputationEntry {
  ipAddress: string;
  riskScore: number;
  violations: Array<{ reasonCode: string; points: number; atIso: string }>;
  blockedUntilMs: number | null;
}

export class IPReputationService {
  private readonly records = new Map<string, IpReputationEntry>();

  public getRiskScore(ipAddress: string): number {
    const entry = this.records.get(ipAddress);
    if (!entry) return 0;
    if (entry.blockedUntilMs && Date.now() > entry.blockedUntilMs) {
      entry.blockedUntilMs = null;
      entry.riskScore = Math.max(0, Math.floor(entry.riskScore * 0.5));
    }
    return entry.riskScore;
  }

  public isBlocked(ipAddress: string): boolean {
    const entry = this.records.get(ipAddress);
    if (!entry || !entry.blockedUntilMs) return false;
    if (Date.now() > entry.blockedUntilMs) {
      entry.blockedUntilMs = null;
      return false;
    }
    return true;
  }

  public recordViolation(ipAddress: string, points: number, reasonCode: string, blockMs?: number): IpReputationEntry {
    const current = this.records.get(ipAddress) ?? {
      ipAddress,
      riskScore: 0,
      violations: [],
      blockedUntilMs: null,
    };
    current.riskScore = Math.min(100, current.riskScore + Math.max(1, points));
    current.violations.unshift({
      reasonCode,
      points,
      atIso: new Date().toISOString(),
    });
    if (current.violations.length > 25) {
      current.violations.length = 25;
    }
    if (blockMs && blockMs > 0) {
      current.blockedUntilMs = Date.now() + blockMs;
    } else if (current.riskScore >= 90) {
      current.blockedUntilMs = Date.now() + 300_000;
    }
    this.records.set(ipAddress, current);
    return current;
  }

  public unblockIp(ipAddress: string): void {
    const entry = this.records.get(ipAddress);
    if (entry) {
      entry.blockedUntilMs = null;
      entry.riskScore = 0;
    }
  }

  public listRiskyIps(): IpReputationEntry[] {
    return Array.from(this.records.values()).filter((r) => r.riskScore > 0 || r.blockedUntilMs !== null);
  }
}
