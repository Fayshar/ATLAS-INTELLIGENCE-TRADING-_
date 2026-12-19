import path from 'path';
import type { AuthStateAccessors } from '../../lib/serverAuth.ts';
import { AgentFirewall } from './ai/AgentFirewall.ts';
import { AgentIsolation } from './ai/AgentIsolation.ts';
import { AgentPrivilegeMonitor } from './ai/AgentPrivilegeMonitor.ts';
import { ContextAccessGuard } from './ai/ContextAccessGuard.ts';
import { PromptInjectionDetector } from './ai/PromptInjectionDetector.ts';
import { ToolPermissionGuard } from './ai/ToolPermissionGuard.ts';
import { createApiSecurityGatewayMiddleware } from './api/APISecurityGateway.ts';
import { OriginValidator } from './api/OriginValidator.ts';
import { RateLimiter } from './api/RateLimiter.ts';
import { RequestValidator } from './api/RequestValidator.ts';
import { SchemaValidator } from './api/SchemaValidator.ts';
import { AccessEvaluator } from './core/AccessEvaluator.ts';
import { EnforcementController } from './core/EnforcementController.ts';
import { FirewallEngine } from './core/FirewallEngine.ts';
import { PolicyEngine } from './core/PolicyEngine.ts';
import { PolicyVersionManager } from './core/PolicyVersionManager.ts';
import { SecurityDecisionEngine } from './core/SecurityDecisionEngine.ts';
import { DataClassification } from './data/DataClassification.ts';
import { DatabaseAccessGuard } from './data/DatabaseAccessGuard.ts';
import { DataExfiltrationDetector } from './data/DataExfiltrationDetector.ts';
import { EncryptionEnforcer } from './data/EncryptionEnforcer.ts';
import { ABACEngine } from './identity/ABACEngine.ts';
import { IdentityVerifier } from './identity/IdentityVerifier.ts';
import { MFAEnforcer } from './identity/MFAEnforcer.ts';
import { RBACEngine } from './identity/RBACEngine.ts';
import { ServiceIdentityVerifier } from './identity/ServiceIdentityVerifier.ts';
import { AnomalyDetection } from './monitoring/AnomalyDetection.ts';
import { AtlasPenetrationTester } from './monitoring/AtlasPenetrationTester.ts';
import { AdinDeceptionNetwork } from './deception/AdinDeceptionNetwork.ts';
import { type AuditAppendFn, ForensicLogger } from './monitoring/ForensicLogger.ts';
import { SecurityEventCollector } from './monitoring/SecurityEventCollector.ts';
import { ThreatDetectionEngine } from './monitoring/ThreatDetectionEngine.ts';
import { DDoSProtection } from './perimeter/DDoSProtection.ts';
import { IPReputationService } from './perimeter/IPReputationService.ts';
import { NetworkFirewall } from './perimeter/NetworkFirewall.ts';
import { WebApplicationFirewall } from './perimeter/WebApplicationFirewall.ts';
import { IncidentManager } from './response/IncidentManager.ts';
import { RecoveryController } from './response/RecoveryController.ts';
import { ServiceIsolation } from './response/ServiceIsolation.ts';
import { ThreatContainment } from './response/ThreatContainment.ts';
import { BrokerConnectionGuard } from './trading/BrokerConnectionGuard.ts';
import { FinancialOperationGuard } from './trading/FinancialOperationGuard.ts';
import { OrderAuthorizationGuard } from './trading/OrderAuthorizationGuard.ts';
import { RiskGuardianBoundary } from './trading/RiskGuardianBoundary.ts';

export interface CreateUsfOptions {
  authAccessors: AuthStateAccessors;
  auditSink?: AuditAppendFn;
  policyDir?: string;
  storageBaseDir?: string;
  onRevokeActorSessions?: (actorEmail: string) => void;
}

export function createUnifiedSecurityFirewall(options: CreateUsfOptions) {
  const policyVersionManager = new PolicyVersionManager(options.policyDir);
  const policyEngine = new PolicyEngine();
  const decisionEngine = new SecurityDecisionEngine();
  const enforcementController = new EnforcementController();

  const identityVerifier = new IdentityVerifier(options.authAccessors);
  const mfaEnforcer = new MFAEnforcer(options.authAccessors);
  const rbacEngine = new RBACEngine();
  const abacEngine = new ABACEngine();
  const serviceIdentityVerifier = new ServiceIdentityVerifier();
  const accessEvaluator = new AccessEvaluator(rbacEngine, abacEngine, mfaEnforcer);

  const ipReputation = new IPReputationService();
  const ddosProtection = new DDoSProtection();
  const networkFirewall = new NetworkFirewall();
  const waf = new WebApplicationFirewall();

  const originValidator = new OriginValidator();
  const schemaValidator = new SchemaValidator();
  const rateLimiter = new RateLimiter(ddosProtection);
  const requestValidator = new RequestValidator(originValidator, schemaValidator);

  const eventCollector = new SecurityEventCollector();
  const anomalyDetection = new AnomalyDetection();
  const threatDetection = new ThreatDetectionEngine(eventCollector);
  const forensicLogger = new ForensicLogger();
  if (options.auditSink) {
    forensicLogger.bindAuditSink(options.auditSink);
  }

  const serviceIsolation = new ServiceIsolation();
  const incidentManager = new IncidentManager();
  const threatContainment = new ThreatContainment(
    serviceIsolation,
    incidentManager,
    ipReputation,
    forensicLogger,
    undefined,
    options.onRevokeActorSessions
  );
  const recoveryController = new RecoveryController(
    serviceIsolation,
    incidentManager,
    forensicLogger
  );
  threatContainment.bindRecoveryController(recoveryController);

  const penetrationTester = new AtlasPenetrationTester({
    policyVersionManager,
    recoveryController,
    forensicLogger,
    storageBaseDir: options.storageBaseDir,
  });

  const adin = new AdinDeceptionNetwork({
    threatDetection,
    threatContainment,
    ipReputation,
    forensicLogger,
  });

  const promptDetector = new PromptInjectionDetector();
  const toolPermissionGuard = new ToolPermissionGuard();
  const agentIsolation = new AgentIsolation();
  const contextAccessGuard = new ContextAccessGuard();
  const agentPrivilegeMonitor = new AgentPrivilegeMonitor(threatDetection, threatContainment);
  const agentFirewall = new AgentFirewall(
    promptDetector,
    toolPermissionGuard,
    agentIsolation,
    contextAccessGuard,
    agentPrivilegeMonitor,
    serviceIsolation
  );

  const dataClassification = new DataClassification();
  const databaseAccessGuard = new DatabaseAccessGuard(
    dataClassification,
    options.storageBaseDir ?? path.resolve(process.cwd(), '.atlas-data')
  );
  const encryptionEnforcer = new EncryptionEnforcer();
  const dataExfiltrationDetector = new DataExfiltrationDetector(
    threatDetection,
    threatContainment
  );

  const brokerConnectionGuard = new BrokerConnectionGuard(networkFirewall);
  const orderAuthorizationGuard = new OrderAuthorizationGuard();
  const riskGuardianBoundary = new RiskGuardianBoundary();
  const financialOperationGuard = new FinancialOperationGuard();

  const firewallEngine = new FirewallEngine({
    policyVersionManager,
    policyEngine,
    accessEvaluator,
    decisionEngine,
    enforcementController,
    identityVerifier,
    serviceIdentityVerifier,
    waf,
    ddos: ddosProtection,
    ipReputation,
    threatDetection,
    containment: threatContainment,
    isolation: serviceIsolation,
    recovery: recoveryController,
    forensicLogger,
  });

  const apiGatewayMiddleware = createApiSecurityGatewayMiddleware({
    firewallEngine,
    requestValidator,
    ipReputation,
  });

  const getTelemetrySnapshot = (auditChainValid = true) => {
    const engineStats = firewallEngine.getStats();
    const incidents = incidentManager.getIncidents();
    const timings = forensicLogger.computeTimingMetrics(incidents);
    const threatMetrics = threatDetection.getMetrics();
    const activeQuarantines = serviceIsolation.getActiveQuarantines();

    return {
      authority: 'INDEPENDENT_SECURITY_AUTHORITY',
      securityState: recoveryController.getState(),
      policyVersion: policyVersionManager.getSnapshot().version,
      policyIntegrityValid: policyVersionManager.getSnapshot().valid,
      policyManifestHash: policyVersionManager.getSnapshot().manifestHash,
      liveTradingHardLock: process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true',
      metrics: {
        threatsDetected: threatMetrics.totalThreatsDetected,
        threatsContained: threatContainment.getContainedCount(),
        deniedRequests: engineStats.deniedCount,
        quarantinedRequests: engineStats.quarantinedCount,
        escalatedRequests: engineStats.escalatedCount,
        totalEvaluations: engineStats.totalEvaluations,
        activeQuarantinesCount: activeQuarantines.length,
        openIncidentsCount: incidentManager.getOpenIncidents().length,
        wafBlockedCount: waf.getBlockedCount(),
        ddosBlockedCount: ddosProtection.getStats().blockedRequestsCount,
        auditChainValid,
        mttdMs: timings.avgMttdMs,
        mttcMs: timings.avgMttcMs,
        mttrMs: timings.avgMttrMs,
      },
      threatCategories: threatMetrics.byCategory,
      activeQuarantines,
      recentIncidents: incidents.slice(0, 25),
      recentEvents: eventCollector.getRecentEvents(30),
      recentDecisions: forensicLogger.getRecentDecisions(25),
      stateTransitions: recoveryController.getTransitions().slice(0, 20),
      pendingRecoveries: recoveryController.getPendingRecoveries(),
      encryptionStatus: encryptionEnforcer.getKeyRingStatus(),
      penetrationTestingSummary: penetrationTester.getStatusSummary(),
      adinSummary: adin.getOverviewSnapshot(),
      timestamp: new Date().toISOString(),
    };
  };

  return {
    policyVersionManager,
    policyEngine,
    decisionEngine,
    enforcementController,
    identityVerifier,
    mfaEnforcer,
    rbacEngine,
    abacEngine,
    serviceIdentityVerifier,
    accessEvaluator,
    ipReputation,
    ddosProtection,
    networkFirewall,
    waf,
    originValidator,
    schemaValidator,
    rateLimiter,
    requestValidator,
    eventCollector,
    anomalyDetection,
    threatDetection,
    forensicLogger,
    serviceIsolation,
    incidentManager,
    threatContainment,
    recoveryController,
    agentFirewall,
    promptDetector,
    toolPermissionGuard,
    agentIsolation,
    contextAccessGuard,
    agentPrivilegeMonitor,
    dataClassification,
    databaseAccessGuard,
    encryptionEnforcer,
    dataExfiltrationDetector,
    brokerConnectionGuard,
    orderAuthorizationGuard,
    riskGuardianBoundary,
    financialOperationGuard,
    firewallEngine,
    apiGatewayMiddleware,
    penetrationTester,
    adin,
    getTelemetrySnapshot,
  };
}

export type UnifiedSecurityFirewall = ReturnType<typeof createUnifiedSecurityFirewall>;
