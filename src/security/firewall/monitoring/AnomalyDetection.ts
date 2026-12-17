export class AnomalyDetection {
  private readonly authFailuresByIp = new Map<string, number[]>();
  private readonly authEmailsByIp = new Map<string, Set<string>>();
  private readonly lastSessionIp = new Map<string, string>();

  public recordAuthAttempt(params: {
    ipAddress: string;
    email: string;
    success: boolean;
  }): {
    anomalyDetected: boolean;
    category?: 'BRUTE_FORCE_AUTH' | 'CREDENTIAL_STUFFING' | 'SUSPICIOUS_LOGIN_PATTERN';
    reasonCode?: string;
  } {
    const ip = params.ipAddress || '127.0.0.1';
    const now = Date.now();
    const fiveMinAgo = now - 300_000;

    if (params.success) {
      this.authFailuresByIp.delete(ip);
      return { anomalyDetected: false };
    }

    const timestamps = (this.authFailuresByIp.get(ip) ?? []).filter((t) => t > fiveMinAgo);
    timestamps.push(now);
    this.authFailuresByIp.set(ip, timestamps);

    const emails = this.authEmailsByIp.get(ip) ?? new Set<string>();
    emails.add(params.email.toLowerCase());
    this.authEmailsByIp.set(ip, emails);

    if (emails.size >= 4 && timestamps.length >= 4) {
      return {
        anomalyDetected: true,
        category: 'CREDENTIAL_STUFFING',
        reasonCode: `CREDENTIAL_STUFFING_MULTI_ACCOUNT:${emails.size}`,
      };
    }

    if (timestamps.length >= 5) {
      return {
        anomalyDetected: true,
        category: 'BRUTE_FORCE_AUTH',
        reasonCode: `BRUTE_FORCE_LOGIN_FAILURES:${timestamps.length}`,
      };
    }

    return { anomalyDetected: false };
  }

  public checkSessionIpConsistency(sessionKey: string, ipAddress: string): boolean {
    const prev = this.lastSessionIp.get(sessionKey);
    if (!prev) {
      this.lastSessionIp.set(sessionKey, ipAddress);
      return true;
    }
    return prev === ipAddress;
  }
}
