# Trading Sessions & GMOS (`docs/markets/trading-sessions.md`)

- **Engine**: `src/domain/gmosCalendar.ts` (DST-aware IANA timezone offsets for `Europe/London`, `America/New_York`, `Asia/Tokyo` dynamically projected to canonical Uganda EAT `UTC+3`, zero DST).
- **Operational Controls**:
  - `LONDON_NY_OVERLAP` prime execution window (dynamically tracked across GMT/BST & EST/EDT shifts).
  - Wednesday Triple-Swap FX caution flag.
  - Weekend / `SESSION_CLOSED` isolation (`src/server/services/marketEngineService.ts`, verified in `pidcpRegression.test.ts`).
