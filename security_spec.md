# ATLAS Security Specification & Zero-Trust Rules TDD

## 1. Data Invariants
1. **Identity Isolation**: Every operational subcollection (`/orders/`, `/risk_state/`, `/strategies/`, `/audit_logs/`, `/incidents/`, `/feature_flags/`) belongs strictly to its parent `userId` (`ownerId == request.auth.uid`), with verified email required (`request.auth.token.email_verified == true`).
2. **PII Isolation**: User email addresses are stored exclusively in `/users/{userId}/private/profile` and restricted to `isOwner(userId) || isAdmin()`.
3. **Self-Assigned Role Prevention**: Users registering `/users/{userId}` can only self-assign `role == 'TRADER'` unless their verified email is the bootstrapped administrator (`fayshar0092@gmail.com`). Users cannot elevate their own `role` on update.
4. **Immutable Audit Trail**: Documents in `/users/{userId}/audit_logs/{auditId}` are append-only (`create` allowed for valid owner, `update` and `delete` strictly forbidden).
5. **Terminal State Locking**: Orders in `/users/{userId}/orders/{orderId}` whose `status` is `FILLED`, `CANCELED`, or `REJECTED` are terminal and cannot be modified.
6. **Temporal Integrity & Path Guard**: All `createdAt` and `updatedAt` timestamps must equal `request.time`. All document IDs (`userId`, `orderId`, `strategyId`, `auditId`, `incidentId`) must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read**: `GET /users/u1/orders` with `auth == null` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Read**: `GET /users/u2/orders/ORD-1` as `u1` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: `CREATE /users/u1/orders/ORD-1` with `email_verified: false` -> `PERMISSION_DENIED`.
4. **Privilege Escalation on Create**: `CREATE /users/u1` with `role: "OWNER"` by non-admin user -> `PERMISSION_DENIED`.
5. **Privilege Escalation on Update (Shadow Field)**: `UPDATE /users/u1` changing `role` from `"TRADER"` to `"OWNER"` -> `PERMISSION_DENIED`.
6. **Ghost Field Injection**: `CREATE /users/u1/orders/ORD-1` including extra field `bypassSafetyGate: true` -> `PERMISSION_DENIED`.
7. **Owner UID Spoofing**: `CREATE /users/u1/orders/ORD-1` with `ownerId: "u2"` while authenticated as `u1` -> `PERMISSION_DENIED`.
8. **ID Poisoning (1.5KB Junk ID)**: `CREATE /users/u1/orders/<1500 chars>` -> `PERMISSION_DENIED`.
9. **Audit Tampering (Update/Delete)**: `UPDATE` or `DELETE` on `/users/u1/audit_logs/AUD-1` -> `PERMISSION_DENIED`.
10. **Terminal Order Mutation**: `UPDATE /users/u1/orders/ORD-1` when existing `status == "FILLED"` -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: `CREATE /users/u1/risk_state/current` with backdated `updatedAt` != `request.time` -> `PERMISSION_DENIED`.
12. **PII Leak**: `GET /users/u2/private/profile` by `u1` -> `PERMISSION_DENIED`.

## 3. Multi-Tenant `Atlas/*` Collection Invariants (`SEC-001..SEC-020`)
1. **Default-Deny Net**: Any unmatched document under `/databases/{database}/documents/{document=**}` is strictly `allow read, write: if false`.
2. **Tenant Ownership & Idempotency**: All 11 `Atlas/*` collections (`organizations`, `users`, `configs`, `strategies`, `signals`, `executions`, `positions`, `riskEvents`, `telemetry`, `auditLogs`, `deployments`) require `ownerId == request.auth.uid` or verified bootstrap admin (`fayshar0092@gmail.com`).
3. **Immutable Telemetry & Signal History**: `/Atlas/signals/{signalId}`, `/Atlas/riskEvents/{riskEventId}`, `/Atlas/telemetry/{telemetryId}`, and `/Atlas/auditLogs/{auditLogId}` forbid `update` and `delete`.
4. **12-State Execution Terminal Lock**: `/Atlas/executions/{executionId}` forbids mutation once `status` is in `['FILLED', 'CANCELLED', 'CANCELED', 'REJECTED', 'EXPIRED']`.
5. **Dual-Control Deployment Approval**: `/Atlas/deployments/{deploymentId}` enforces `incoming().approverId != existing().ownerId && isAdmin()` when transitioning to `APPROVED` — self-approval fails closed in Firestore Rules AND Express MAS middleware.

## 4. Phase 3 STRIDE Threat Model & Red-Team Controls
- **Spoofing**: Scrypt salted password hashes + HS256 JWT / RS256 Firebase JWT + JTI revocation list + single-use 30s WebSocket tickets + TOTP step-up MFA (`verifyStepUpMfaForPrincipal`).
- **Tampering**: SHA-256 hash-chained audit logs, AES-256-GCM AAD-bound envelopes (`orgId|providerId|keyVersion|scope`), ECDSA P-256 Risk Guardian tokens verified with public-key-only Execution Gateway verifier.
- **Repudiation**: Dual-timestamped (`observedAt`, `receivedAt`) lineage + immutable Outbox events + SHA-256 ADR promotion checksums.
- **Information Disclosure**: Server-side secret isolation (zero `VITE_*` broker/API keys), redacted error payloads, isolated `/users/{uid}/private/profile`, `PAPER_RESEARCH` vs `LIVE_PRODUCTION` keyring separation.
- **Denial of Service**: Token-bucket rate limiting (`429 RATE_LIMIT_EXHAUSTED`), WebSocket ping/pong heartbeat reaper, stale sequence drop, and zero-blind-retry `SYMBOL_RECONCILING_HALT` (`423`).
- **Elevation of Privilege**: 7-role RBAC matrix (`OWNER`, `MASTER_ADMIN`, `ADMIN`, `TRADER`, `RESEARCHER`, `VIEWER`, `SYSTEM_AGENT`), `isSelfAssignableRole` guard, maker-checker non-self-approval, and server-side `ATLAS_LIVE_TRADING_ENABLED !== "true"` lock blocking `L3–L5` live autonomy.

## 5. Phase 3 Red-Team Penetration Assertions
1. **Paper vs Live Keyring Cross-Rejection**: An ECDSA grant or AES-256-GCM envelope sealed under `PAPER_RESEARCH` must fail verification/decryption in `LIVE_PRODUCTION` context and vice versa.
2. **Revoked Key Rejection**: Once a `keyId` is marked `REVOKED` after rotation, all previously signed tokens using that `keyId` fail Execution Gateway verification immediately.
3. **96-Bit Nonce Replay Rejection**: Re-submitting any previously consumed Risk Grant nonce deterministically fails with `NONCE_REPLAY_REJECTED`.
4. **Encrypted Backup Tamper Isolation**: A 1-bit modification to encrypted backup ciphertext or AAD context raises AEAD tag mismatch and leaves live runtime state untouched.
5. **Binance Secondary Maker-Only Guard**: Market-taker orders routed to secondary `BINANCE` BTCUSDT rail are rejected with `BINANCE_MAKER_ONLY_REQUIRED`.
6. **Live Autonomy Fail-Closed Lock**: Attempting `L3_SUPERVISED_LIVE` promotion while `ATLAS_LIVE_TRADING_ENABLED !== "true"` or before Release Gates A–E pass must return HTTP `403`/`422` and preserve `phaseCeiling`.

