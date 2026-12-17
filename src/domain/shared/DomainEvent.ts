export interface DomainEvent {
  readonly eventType: string;
  readonly occurredAtUtc: string;
  readonly aggregateId: string;
  readonly payload: Record<string, unknown>;
}
