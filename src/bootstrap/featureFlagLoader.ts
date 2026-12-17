import {
  featureFlagsConfig,
  type FeatureFlagKey,
  type FeatureFlagMap,
} from '../config/featureFlags.ts';

export class FeatureFlagLoader {
  private readonly flags: FeatureFlagMap;

  constructor(overrides: Partial<FeatureFlagMap> = {}) {
    this.flags = {
      ...featureFlagsConfig,
      ...overrides,
    };
  }

  isEnabled(flag: FeatureFlagKey): boolean {
    return Boolean(this.flags[flag]);
  }

  getAll(): FeatureFlagMap {
    return { ...this.flags };
  }
}
