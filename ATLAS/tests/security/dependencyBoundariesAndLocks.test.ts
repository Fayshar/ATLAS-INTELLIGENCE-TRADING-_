import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { checkAllDomainPurity } from '../../../scripts/check_domain_purity.ts';
import {
  CORE_BROKER_CONNECTOR_CAPABILITIES,
  getExnessCapabilitySpec,
  getIbkrCapabilitySpec,
  getOandaCapabilitySpec,
} from '../../integrations/brokers/index.ts';
import { isLiveTradingHardLocked } from '../../governance/emergency_controls/index.ts';

describe('Security & Structural Governance Verification Across ATLAS/', () => {
  it('verifies canonical ATLAS/ modular directory hierarchy exists on disk', () => {
    const requiredDirs = [
      'ATLAS/apps/frontend',
      'ATLAS/apps/backend',
      'ATLAS/apps/workers',
      'ATLAS/core/orchestrator',
      'ATLAS/core/event_bus',
      'ATLAS/core/scheduler',
      'ATLAS/core/state_manager',
      'ATLAS/core/configuration',
      'ATLAS/divisions/market_intelligence',
      'ATLAS/divisions/research_discovery',
      'ATLAS/divisions/relationship_intelligence',
      'ATLAS/divisions/analytical_intelligence',
      'ATLAS/divisions/strategy_intelligence',
      'ATLAS/divisions/decision_intelligence',
      'ATLAS/divisions/risk_guardian',
      'ATLAS/divisions/execution_intelligence',
      'ATLAS/divisions/portfolio_intelligence',
      'ATLAS/divisions/learning_evolution',
      'ATLAS/intelligence/models',
      'ATLAS/intelligence/knowledge_graph',
      'ATLAS/intelligence/feature_store',
      'ATLAS/intelligence/model_registry',
      'ATLAS/intelligence/evaluation',
      'ATLAS/infrastructure/database',
      'ATLAS/infrastructure/redis',
      'ATLAS/infrastructure/storage',
      'ATLAS/infrastructure/monitoring',
      'ATLAS/infrastructure/security',
      'ATLAS/integrations/brokers/exness',
      'ATLAS/integrations/brokers/oanda',
      'ATLAS/integrations/brokers/interactive_brokers',
      'ATLAS/integrations/market_data',
      'ATLAS/integrations/economic_data',
      'ATLAS/governance/permissions',
      'ATLAS/governance/audit',
      'ATLAS/governance/risk_policies',
      'ATLAS/governance/approvals',
      'ATLAS/governance/emergency_controls',
      'ATLAS/tests/unit',
      'ATLAS/tests/integration',
      'ATLAS/tests/backtesting',
      'ATLAS/tests/simulation',
      'ATLAS/tests/security',
    ];

    for (const rel of requiredDirs) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(true);
    }
  });

  it('enforces zero I/O, framework, or env violations across pure ATLAS/orchestrator, intelligence contracts, knowledge_graph & divisions', () => {
    const pureTargets = [
      'ATLAS/core/orchestrator',
      'ATLAS/intelligence/contracts',
      'ATLAS/intelligence/knowledge_graph',
      'ATLAS/divisions',
    ];
    for (const target of pureTargets) {
      const violations = checkAllDomainPurity(path.resolve(process.cwd(), target));
      expect(violations).toEqual([]);
    }
  });

  it('enforces ATLAS_LIVE_TRADING_ENABLED hard lock and Exness -> Binance -> IBKR -> OANDA acquisition order', () => {
    expect(isLiveTradingHardLocked()).toBe(true);

    const exness = getExnessCapabilitySpec();
    const binance = CORE_BROKER_CONNECTOR_CAPABILITIES.find((b) => b.connectorId === 'BINANCE');
    const ibkr = getIbkrCapabilitySpec();
    const oanda = getOandaCapabilitySpec();

    expect(exness?.integrationOrder).toBe(1);
    expect(exness?.integrationRole).toBe('PRIMARY_FOREX');
    expect(binance?.integrationOrder).toBe(2);
    expect(ibkr?.integrationOrder).toBe(3);
    expect(oanda?.integrationOrder).toBe(4);

    for (const cap of CORE_BROKER_CONNECTOR_CAPABILITIES) {
      expect(cap.sandboxEnvironment.autoGenerationAllowed).toBe(false);
      expect(cap.liveEnvironment.autoGenerationAllowed).toBe(false);
      expect(cap.riskGuardianPolicy.requiresSignedRiskGrant).toBe(true);
      expect(cap.riskGuardianPolicy.requireAsymmetricEcdsaSig).toBe(true);
    }
  });

  it('enforces structural isolation of ATLAS-Gemini research adapter from Risk Guardian, Execution, and Broker Vaults', () => {
    const gwPath = path.resolve(process.cwd(), 'src/lib/geminiResearchGateway.ts');
    const source = fs.readFileSync(gwPath, 'utf8');
    const forbiddenImports = [
      'riskAuthorization',
      'riskSigningAuthority',
      'brokerCredentialVault',
      'brokerIntegration',
      'paperTradingEngine',
      'orderLifecycleFsm',
    ];
    for (const forbidden of forbiddenImports) {
      expect(source).not.toMatch(new RegExp(`from\\s+['"][^'"]*${forbidden}`, 'i'));
    }
    expect(source).toContain('advisoryOnly: true');
  });
});
