export const AUTONOMY_LEVELS = [
  'L0_SHADOW_PAPER',
  'L1_ASSISTED_COPILOT',
  'L2_GUARDED_PAPER_AUTO',
  'L3_SUPERVISED_LIVE',
  'L4_BOUNDED_AUTO_LIVE',
  'L5_FULL_AUTONOMOUS',
] as const;

export type SharedAutonomyLevel = (typeof AUTONOMY_LEVELS)[number];
