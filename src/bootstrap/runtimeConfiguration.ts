import { configBundle, type AtlasConfigBundle } from '../config/index.ts';
import { featureFlagsConfig, type FeatureFlagMap } from '../config/featureFlags.ts';

export function loadRuntimeConfiguration(): AtlasConfigBundle {
  return configBundle;
}

export function loadFeatureFlagsSnapshot(): FeatureFlagMap {
  return { ...featureFlagsConfig };
}
