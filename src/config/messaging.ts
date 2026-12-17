import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface MessagingConfig {
  readonly outboxMaxAttempts: number;
  readonly outboxRetryBaseMs: number;
  readonly outboxRetryMaxMs: number;
  readonly maxEventLogSize: number;
  readonly maxProcessedEventIds: number;
}

export const messagingConfig = deepFreeze<MessagingConfig>({
  outboxMaxAttempts: 3,
  outboxRetryBaseMs: 500,
  outboxRetryMaxMs: 30_000,
  maxEventLogSize: 400,
  maxProcessedEventIds: 1500,
});
