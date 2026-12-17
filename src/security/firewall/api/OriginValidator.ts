export class OriginValidator {
  public isAllowedOrigin(origin: string | undefined, requestHost?: string): {
    allowed: boolean;
    reasonCode: string;
  } {
    if (!origin || !origin.trim()) {
      return { allowed: true, reasonCode: 'NO_ORIGIN_HEADER' };
    }

    let url: URL;
    try {
      url = new URL(origin.trim());
    } catch {
      return { allowed: false, reasonCode: 'MALFORMED_ORIGIN_HEADER' };
    }

    if (requestHost && url.host === requestHost) {
      return { allowed: true, reasonCode: 'SAME_HOST_ORIGIN' };
    }

    if (
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.hostname === '::1'
    ) {
      return { allowed: true, reasonCode: 'LOOPBACK_DEV_ORIGIN' };
    }

    const configuredAppUrl = process.env.APP_URL?.trim();
    if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
      try {
        if (new URL(configuredAppUrl).origin === url.origin) {
          return { allowed: true, reasonCode: 'APP_URL_ALLOWLIST' };
        }
      } catch {
        // Ignore malformed APP_URL
      }
    }

    const extraOrigins = (process.env.ALLOWED_ORIGIN ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraOrigins.includes(url.origin)) {
      return { allowed: true, reasonCode: 'ALLOWED_ORIGIN_ENV_MATCH' };
    }

    if (
      url.hostname === 'aistudio.google.com' ||
      url.hostname.endsWith('.aistudio.google.com') ||
      url.hostname.endsWith('.google.com') ||
      url.hostname.endsWith('.run.app') ||
      url.hostname.endsWith('.googleusercontent.com') ||
      url.hostname.endsWith('.usercontent.goog')
    ) {
      return { allowed: true, reasonCode: 'TRUSTED_PLATFORM_ORIGIN' };
    }

    return { allowed: false, reasonCode: 'UNTRUSTED_ORIGIN' };
  }
}
