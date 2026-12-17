import { DDoSProtection } from '../perimeter/DDoSProtection.ts';

export class RateLimiter {
  constructor(private readonly ddos: DDoSProtection) {}

  public checkRequest(ipAddress: string, routePath: string): {
    allowed: boolean;
    remaining: number;
    reasonCode: string;
  } {
    return this.ddos.checkAndRecord(ipAddress, routePath);
  }
}
