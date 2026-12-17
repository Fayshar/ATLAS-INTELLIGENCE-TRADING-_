export interface OutboxCompatibleEventEnvelope<TPayload = Record<string, unknown>> {
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  correlationId: string;
  sequence: number;
  occurredAtUtc: string;
  occurredAtEat: string;
  payload: TPayload;
}
