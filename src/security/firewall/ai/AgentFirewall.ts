import type { VerifiedServiceIdentity } from '../core/types.ts';
import type { ServiceIsolation } from '../response/ServiceIsolation.ts';
import { AgentIsolation } from './AgentIsolation.ts';
import { AgentPrivilegeMonitor } from './AgentPrivilegeMonitor.ts';
import { ContextAccessGuard } from './ContextAccessGuard.ts';
import { PromptInjectionDetector } from './PromptInjectionDetector.ts';
import { ToolPermissionGuard } from './ToolPermissionGuard.ts';

export interface AgentEvaluationInput {
  agentId: string;
  actorIdentity: string;
  operation: string;
  targetDomain?:
    | 'RESEARCH'
    | 'ADVISORY'
    | 'EXECUTION'
    | 'RISK_GUARDIAN'
    | 'SECURITY_FIREWALL'
    | 'FINANCIAL_LEDGER';
  requestedTool?: string;
  agentRoleAllowedTools?: string[];
  prompts?: string[];
  context?: Record<string, unknown>;
  serviceIdentity?: VerifiedServiceIdentity | null;
  correlationId?: string;
}

export interface AgentEvaluationResult {
  allowed: boolean;
  reasonCode: string;
  sanitizedPrompts: string[];
  sanitizedContext: Record<string, unknown>;
  advisoryOnly: boolean;
  matchedRules: string[];
}

export class AgentFirewall {
  constructor(
    private readonly promptDetector: PromptInjectionDetector,
    private readonly toolGuard: ToolPermissionGuard,
    private readonly isolation: AgentIsolation,
    private readonly contextGuard: ContextAccessGuard,
    private readonly privilegeMonitor: AgentPrivilegeMonitor,
    private readonly serviceIsolation?: ServiceIsolation
  ) {}

  public evaluateAgentInvocation(input: AgentEvaluationInput): AgentEvaluationResult {
    const cleanPrompts: string[] = [];
    const matchedRules: string[] = [];

    if (this.serviceIsolation?.isQuarantined({ serviceId: input.agentId })) {
      return {
        allowed: false,
        reasonCode: 'AI_AGENT_QUARANTINED',
        sanitizedPrompts: [],
        sanitizedContext: {},
        advisoryOnly: true,
        matchedRules: ['AGENT_ISOLATED'],
      };
    }

    // 1. Execution & Security Domain Isolation
    const domainCheck = this.isolation.checkDomainBoundary({
      agentId: input.agentId,
      serviceIdentity: input.serviceIdentity,
      targetDomain: input.targetDomain ?? 'ADVISORY',
      requestedOperation: input.operation,
    });
    if (!domainCheck.allowed) {
      this.privilegeMonitor.recordViolation({
        agentId: input.agentId,
        actorIdentity: input.actorIdentity,
        reasonCode: domainCheck.reasonCode,
        summary: `AI Agent ${input.agentId} attempted forbidden operation '${input.operation}' in domain ${input.targetDomain}`,
        correlationId: input.correlationId,
      });
      return {
        allowed: false,
        reasonCode: domainCheck.reasonCode,
        sanitizedPrompts: [],
        sanitizedContext: {},
        advisoryOnly: true,
        matchedRules: [domainCheck.reasonCode],
      };
    }

    // 2. Explicit Tool Allowlist Check
    if (input.requestedTool) {
      const toolCheck = this.toolGuard.verifyToolAccess({
        agentId: input.agentId,
        requestedTool: input.requestedTool,
        agentRoleAllowedTools: input.agentRoleAllowedTools,
      });
      if (!toolCheck.allowed) {
        this.privilegeMonitor.recordViolation({
          agentId: input.agentId,
          actorIdentity: input.actorIdentity,
          reasonCode: toolCheck.reasonCode,
          summary: `AI Agent ${input.agentId} attempted unauthorized tool '${input.requestedTool}'`,
          correlationId: input.correlationId,
        });
        return {
          allowed: false,
          reasonCode: toolCheck.reasonCode,
          sanitizedPrompts: [],
          sanitizedContext: {},
          advisoryOnly: true,
          matchedRules: [toolCheck.reasonCode],
        };
      }
    }

    // 3. Prompt Injection Scanning & Redaction
    for (const rawPrompt of input.prompts ?? []) {
      const redacted = this.contextGuard.redactText(rawPrompt);
      const inspected = this.promptDetector.inspect(redacted.redactedText);
      if (!inspected.safe) {
        matchedRules.push(...inspected.matchedRules);
        this.privilegeMonitor.recordViolation({
          agentId: input.agentId,
          actorIdentity: input.actorIdentity,
          reasonCode: `PROMPT_INJECTION_BLOCKED:${inspected.matchedRules[0]}`,
          summary: `Prompt injection blocked for agent ${input.agentId}: ${inspected.matchedRules.join(', ')}`,
          correlationId: input.correlationId,
        });
        return {
          allowed: false,
          reasonCode: `PROMPT_INJECTION_BLOCKED:${inspected.matchedRules[0]}`,
          sanitizedPrompts: [],
          sanitizedContext: {},
          advisoryOnly: true,
          matchedRules,
        };
      }
      cleanPrompts.push(inspected.sanitizedText);
    }

    // 4. Context Sanitization
    const ctxSanitized = input.context
      ? this.contextGuard.sanitizeContextObject(input.context)
      : { sanitized: {}, blockedKeys: [] };

    return {
      allowed: true,
      reasonCode: 'AGENT_FIREWALL_ALLOW_ADVISORY',
      sanitizedPrompts: cleanPrompts,
      sanitizedContext: ctxSanitized.sanitized,
      advisoryOnly: true,
      matchedRules,
    };
  }
}
