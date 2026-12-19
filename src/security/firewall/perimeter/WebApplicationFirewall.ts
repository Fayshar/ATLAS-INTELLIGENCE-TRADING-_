const DANGEROUS_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '$where',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$regex',
  '$in',
  '$nin',
  '$or',
  '$and',
  '$expr',
]);

const SQLI_PATTERN =
  /(\bunion\s+(all\s+)?select\b|\bdrop\s+table\b|\binsert\s+into\b|\bdelete\s+from\b|'\s*or\s*'1'\s*=\s*'1|'\s*or\s+1\s*=\s*1\b|--\s*$|;\s*(drop|shutdown|exec|xp_))/i;
const XSS_PATTERN =
  /(<\s*script\b|<\/\s*script\s*>|\bon(error|load|mouseover|focus)\s*=|\bjavascript\s*:)/i;
const PATH_TRAVERSAL_PATTERN = /(^|[\\/])\.\.([\\/]|$)|%2e%2e|%252e%252e/i;
const CMD_INJECTION_PATTERN =
  /(\$\([^)]+\)|`[^`]{2,}`|\bcat\s+\/etc\/|(\|\||&&|\|)\s*(sh|bash|nc|curl|wget|rm|cat|echo|id|whoami|ls|chmod|chown|python|node|perl)\b|;\s*(rm\s+-rf|cat\s+\/etc|curl\s+|wget\s+|echo\s+|whoami\b|id\b))/i;

export interface WafInspectionResult {
  clean: boolean;
  threats: string[];
}

export class WebApplicationFirewall {
  private blockedCount = 0;

  private inspectValue(value: unknown, depth: number, threats: Set<string>, isPromptField = false): void {
    if (depth > 14) {
      threats.add('MAX_JSON_DEPTH_EXCEEDED');
      return;
    }

    if (typeof value === 'string') {
      if (value.includes('\u0000') || /%00/i.test(value)) {
        threats.add('NULL_BYTE_INJECTION');
      }
      if (!isPromptField && PATH_TRAVERSAL_PATTERN.test(value)) {
        threats.add('PATH_TRAVERSAL');
      }
      if (XSS_PATTERN.test(value)) {
        threats.add('XSS_PAYLOAD');
      }
      if (SQLI_PATTERN.test(value)) {
        threats.add('SQL_INJECTION');
      }
      if (CMD_INJECTION_PATTERN.test(value)) {
        threats.add('COMMAND_INJECTION');
      }
      return;
    }

    if (Array.isArray(value)) {
      if (value.length > 500) {
        threats.add('EXCESSIVE_ARRAY_LENGTH');
        return;
      }
      for (const item of value) {
        this.inspectValue(item, depth + 1, threats, isPromptField);
      }
      return;
    }

    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      const ownKeys = Object.getOwnPropertyNames(obj);
      if (ownKeys.length > 400) {
        threats.add('EXCESSIVE_OBJECT_KEYS');
        return;
      }
      for (const key of ownKeys) {
        if (DANGEROUS_KEYS.has(key)) {
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
            threats.add('PROTOTYPE_POLLUTION');
          } else {
            threats.add('NOSQL_OPERATOR_INJECTION');
          }
        }
        const childPromptFlag =
          isPromptField ||
          key === 'rawText' ||
          key === 'question' ||
          key === 'operatorQuestion' ||
          key === 'query' ||
          key === 'marketContext' ||
          key === 'incidentSummary';
        this.inspectValue(obj[key], depth + 1, threats, childPromptFlag);
      }
    }
  }

  public inspectRequest(req: {
    method: string;
    path: string;
    query?: Record<string, unknown>;
    body?: unknown;
    headers?: Record<string, string | string[] | undefined>;
  }): WafInspectionResult {
    const threats = new Set<string>();

    if (PATH_TRAVERSAL_PATTERN.test(req.path) || req.path.includes('\u0000') || /%00/i.test(req.path)) {
      threats.add('PATH_TRAVERSAL');
    }

    if (req.query) {
      this.inspectValue(req.query, 0, threats);
    }

    if (req.body !== undefined && req.body !== null) {
      this.inspectValue(req.body, 0, threats);
    }

    const list = Array.from(threats);
    if (list.length > 0) {
      this.blockedCount += 1;
    }
    return {
      clean: list.length === 0,
      threats: list,
    };
  }

  public getBlockedCount(): number {
    return this.blockedCount;
  }
}
