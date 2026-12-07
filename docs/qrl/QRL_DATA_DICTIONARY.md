# ATLAS QRL v1.0 Data Dictionary

- **`QrlOhlcvBar`**: `{ timestampMs, timeframeDurationMs, dateUtc, open, high, low, close, volume, spreadPrice?, isNewsWindow? }`
- **`MarketDataQualityReport`**: Provenance metadata (`dataOrigin: REAL_HISTORICAL_DATASET | SYNTHETIC_CONTROL_BENCHMARK`), gap count, duplicate timestamp count, outlier Z-score count (`|z| > 4.5`), OHLC anomaly count, causal closed-bar count, `integrityScorePct`, `datasetSha256`.
- **`QrlRegimeAssessment`**: Separated `directionalBias`, `confirmedEntrySignal`, `regimeClassification` (8 states), `separationAtr`, `slopeFast`, `slopeSlow`, `kaufmanEfficiencyRatio`, `evidence`, `supportingMeasurements`, `conflictingMeasurements`, `invalidatingConditions`.
- **`QrlCostAttributionWaterfall`**: 6 cumulative PnL stages (`stage1GrossPnlUsd` through `stage6NetAllCostsUsd`), `totalCostDragUsd`, `totalCostDragUgx`, `stage6NetAllCostsUgx`, `profitabilityFlippedNegative`, `explicitCostAssumptions`.
- **`QrlRandomizedBenchmarkResult`**: `numSimulations`, `observedNetProfitUsd`, `randomMeanNetProfitUsd`, `randomPercentilesNetProfitUsd (p05..p95)`, `empiricalPValueNetProfit`, `empiricalPValueSharpe`, `zScoreVsRandomNull`, `beatsRandomAtAlpha05`.
- **`FrictionCalibrationResult`**: `riskUsd`, `rewardToRiskWg`, `riskUnitFrictionShareCr`, `breakEvenWinRatePbe`, `netExpectancyR`, `holdingHorizonVerdict`.
- **`ProcessRuleAdherenceGrade`**: `contextScore`, `triggerScore`, `riskScore`, `frictionScore`, `totalScore`, `letterGrade`, `outcomeIndependent: true`.
