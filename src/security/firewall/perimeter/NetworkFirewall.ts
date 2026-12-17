export interface EgressValidationOptions {
  allowConfiguredSidecarLoopback?: boolean;
  allowedHostAllowlist?: string[];
  requireHttps?: boolean;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

export function isPrivateOrRestrictedIpOrHost(hostRaw: string): {
  restricted: boolean;
  reasonCode?: string;
} {
  const host = hostRaw.replace(/^\[|\]$/g, '').trim().toLowerCase();
  if (!host) return { restricted: true, reasonCode: 'EMPTY_EGRESS_HOST' };

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return { restricted: true, reasonCode: 'SSRF_INTERNAL_HOSTNAME_BLOCKED' };
  }

  // IPv6 loopback / unspecified / link-local / ULA / IPv4-mapped
  if (
    host === '::1' ||
    host === '::' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:')
  ) {
    return { restricted: true, reasonCode: 'SSRF_RESTRICTED_IPV6_BLOCKED' };
  }

  const ipv4Int = ipv4ToInt(host);
  if (ipv4Int !== null) {
    const a = (ipv4Int >>> 24) & 0xff;
    const b = (ipv4Int >>> 16) & 0xff;
    // 0.0.0.0/8, 127.0.0.0/8, 10.0.0.0/8, 169.254.0.0/16 (cloud metadata), 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10 (CGNAT)
    if (
      a === 0 ||
      a === 127 ||
      a === 10 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    ) {
      return { restricted: true, reasonCode: 'SSRF_PRIVATE_OR_METADATA_IP_BLOCKED' };
    }
  }

  return { restricted: false };
}

export class NetworkFirewall {
  public validateOutboundUrl(
    rawUrl: string,
    options?: EgressValidationOptions
  ): { allowed: boolean; normalizedUrl?: string; reasonCode: string } {
    if (!rawUrl || typeof rawUrl !== 'string') {
      return { allowed: false, reasonCode: 'EMPTY_EGRESS_URL' };
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return { allowed: false, reasonCode: 'MALFORMED_EGRESS_URL' };
    }

    if (parsed.username || parsed.password) {
      return { allowed: false, reasonCode: 'URL_USERINFO_FORBIDDEN' };
    }

    const requireHttps = options?.requireHttps ?? true;
    const schemeAllowed = requireHttps
      ? parsed.protocol === 'https:' || parsed.protocol === 'wss:'
      : parsed.protocol === 'https:' ||
        parsed.protocol === 'wss:' ||
        parsed.protocol === 'http:' ||
        parsed.protocol === 'ws:';

    if (!schemeAllowed) {
      // Allow configured local FastAPI sidecar loopback exception when explicitly enabled
      if (
        options?.allowConfiguredSidecarLoopback &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
      ) {
        return {
          allowed: true,
          normalizedUrl: parsed.toString().replace(/\/+$/, ''),
          reasonCode: 'AUTHORIZED_SIDECAR_LOOPBACK',
        };
      }
      return { allowed: false, reasonCode: 'DISALLOWED_EGRESS_SCHEME' };
    }

    if (
      options?.allowConfiguredSidecarLoopback &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return {
        allowed: true,
        normalizedUrl: parsed.toString().replace(/\/+$/, ''),
        reasonCode: 'AUTHORIZED_SIDECAR_LOOPBACK',
      };
    }

    const ipCheck = isPrivateOrRestrictedIpOrHost(parsed.hostname);
    if (ipCheck.restricted) {
      return {
        allowed: false,
        reasonCode: ipCheck.reasonCode ?? 'SSRF_RESTRICTED_TARGET',
      };
    }

    if (options?.allowedHostAllowlist && options.allowedHostAllowlist.length > 0) {
      const hostname = parsed.hostname.toLowerCase();
      const matched = options.allowedHostAllowlist.some((allowed) => {
        const clean = allowed.toLowerCase();
        return hostname === clean || hostname.endsWith(`.${clean}`);
      });
      if (!matched) {
        return { allowed: false, reasonCode: 'EGRESS_HOST_NOT_IN_ALLOWLIST' };
      }
    }

    return {
      allowed: true,
      normalizedUrl: parsed.toString().replace(/\/+$/, ''),
      reasonCode: 'EGRESS_URL_ALLOWED',
    };
  }
}
