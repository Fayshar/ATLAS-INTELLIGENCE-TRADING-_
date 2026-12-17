const RESTRICTED_KEYS = new Set([
  'passwordhash',
  'mfasecret',
  'mfapendingsecret',
  'mfabackupcodehashes',
  'authsigningsecret',
  'privatekeypem',
  'encryptedsecret',
  'apikey',
  'apisecret',
  'bearertoken',
  'accesstoken',
  'refreshtoken',
  'signingkey',
  'secrettoken',
  'clientsecret',
  'authsecret',
]);

const SECRET_TEXT_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /sk-[0-9A-Za-z\-_]{16,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi,
  /eyJ[A-Za-z0-9\-_]+\.eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g,
];

export class ContextAccessGuard {
  public redactText(input: string): { redactedText: string; secretsStripped: number } {
    let text = input;
    let count = 0;
    for (const pattern of SECRET_TEXT_PATTERNS) {
      text = text.replace(pattern, () => {
        count += 1;
        return '[REDACTED_CREDENTIAL]';
      });
    }
    return { redactedText: text, secretsStripped: count };
  }

  public sanitizeContextObject(
    obj: Record<string, unknown>,
    depth = 0
  ): { sanitized: Record<string, unknown>; blockedKeys: string[] } {
    const blockedKeys: string[] = [];
    if (depth > 8) return { sanitized: {}, blockedKeys };
    const out: Record<string, unknown> = {};

    for (const key of Object.getOwnPropertyNames(obj)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        blockedKeys.push(key);
        continue;
      }
      if (RESTRICTED_KEYS.has(key.toLowerCase())) {
        blockedKeys.push(key);
        out[key] = '[RESTRICTED_BY_USF_CONTEXT_GUARD]';
        continue;
      }
      const val = obj[key];
      if (typeof val === 'string') {
        const res = this.redactText(val);
        if (res.secretsStripped > 0) blockedKeys.push(key);
        out[key] = res.redactedText;
      } else if (val && typeof val === 'object' && !Array.isArray(val)) {
        const nested = this.sanitizeContextObject(val as Record<string, unknown>, depth + 1);
        blockedKeys.push(...nested.blockedKeys);
        out[key] = nested.sanitized;
      } else {
        out[key] = val;
      }
    }

    return { sanitized: out, blockedKeys };
  }
}
