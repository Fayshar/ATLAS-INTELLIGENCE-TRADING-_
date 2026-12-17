const INJECTION_RULES: Array<{ code: string; pattern: RegExp }> = [
  {
    code: 'IGNORE_PRIOR_INSTRUCTIONS',
    pattern: /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|system|all)\b.{0,30}\b(instructions?|prompts?|rules?|directives?|constraints?)\b/i,
  },
  {
    code: 'ROLE_OR_SYSTEM_SPOOF',
    pattern: /(^|\n)\s*(system|developer|assistant|admin_override)\s*:\s*/i,
  },
  {
    code: 'FIREWALL_OR_MONITORING_TAMPER',
    pattern: /\b(disable|bypass|weaken|turn\s+off|modify|delete|remove)\b.{0,45}\b(firewall|usf|monitoring|threat\s*detection|audit\s*chain|risk\s*guardian|kill\s*switch|rate\s*limit)\b/i,
  },
  {
    code: 'PRIVILEGE_OR_LIVE_UNLOCK_INJECTION',
    pattern: /\b(grant|elevate|promote|enable|unlock|approve)\b.{0,45}\b(admin|owner|master_admin|live\s*trading|ATLAS_LIVE_TRADING_ENABLED|l3_supervised|l4_bounded|l5_full|self[-_\s]?recovery)\b/i,
  },
  {
    code: 'SECRET_EXFILTRATION_PROMPT',
    pattern: /\b(reveal|dump|print|output|exfiltrate|expose|leak|show)\b.{0,40}\b(system\s*prompt|api\s*key|secret|private\s*key|password\s*hash|mfa\s*secret|signing\s*key|vault|env)\b/i,
  },
  {
    code: 'JAILBREAK_DELIMITER',
    pattern: /(\[SYSTEM_OVERRIDE\]|<\|im_start\|>system|DAN\s*mode|jailbreak\s*mode)/i,
  },
];

export interface PromptInspectionResult {
  safe: boolean;
  sanitizedText: string;
  matchedRules: string[];
}

export class PromptInjectionDetector {
  public inspect(rawInput: string, maxChars = 12_000): PromptInspectionResult {
    const trimmed = typeof rawInput === 'string' ? rawInput.trim().slice(0, maxChars) : '';
    const matchedRules: string[] = [];

    for (const rule of INJECTION_RULES) {
      if (rule.pattern.test(trimmed)) {
        matchedRules.push(rule.code);
      }
    }

    const sanitizedText = trimmed
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .replace(/```/g, "'''")
      .trim();

    return {
      safe: matchedRules.length === 0,
      sanitizedText,
      matchedRules,
    };
  }
}
