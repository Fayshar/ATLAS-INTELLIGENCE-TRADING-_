export const INCIDENT_SEVERITIES = ['INFO', 'WARNING', 'CRITICAL'] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];
