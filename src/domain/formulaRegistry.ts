// Pure Domain Layer — ATLAS Master Mathematical Formula Registry & Numerical Integrity Guards
// Implements §12 (Numerical & Computational Integrity), §14 (Formula Governance & Registry Schema),
// and §15 (AMICA Verification Classifications).
// Zero I/O, zero Node builtins, zero React/Express/process.env imports.

export type FormulaLifecycleStatus =
  | 'PROPOSED'
  | 'SPECIFIED'
  | 'IMPLEMENTED'
  | 'UNIT_TESTED'
  | 'CALIBRATED'
  | 'OUT_OF_SAMPLE_VALIDATED'
  | 'SHADOW'
  | 'APPROVED'
  | 'SUSPENDED'
  | 'DEPRECATED';

export type FormulaVerificationClass =
  | 'MATHEMATICAL_CORRECTNESS'
  | 'DIMENSIONAL_CORRECTNESS'
  | 'NUMERICAL_CORRECTNESS'
  | 'STATISTICAL_VALIDITY'
  | 'CALIBRATION_VALIDITY'
  | 'IMPLEMENTATION_CORRECTNESS'
  | 'OPERATIONAL_VALIDITY'
  | 'RISK_VALIDITY';

export type AmicaFindingClassification =
  | 'MATHEMATICALLY_INCORRECT'
  | 'IMPLEMENTATION_ERROR'
  | 'CALIBRATION_ERROR'
  | 'STATISTICALLY_UNSUPPORTED'
  | 'NUMERICALLY_UNSTABLE'
  | 'DATA_INVALIDITY'
  | 'ACCEPTABLE';

export interface FormulaRegistryRecord {
  formula_id: string;
  formula_name: string;
  domain: string;
  mathematical_expression: string;
  variable_definitions: Record<string, string>;
  input_units: string;
  output_units: string;
  assumptions: string[];
  parameter_definitions: Record<string, string>;
  parameter_estimation_method: string;
  calibration_dataset: string;
  calibration_window: string;
  lookahead_policy: string;
  missing_data_policy: string;
  numerical_stability_policy: string;
  implementation_path: string;
  reference_implementation: string;
  unit_tests: string[];
  property_tests: string[];
  validation_results: string;
  known_limitations: string;
  version: string;
  lifecycle_status: FormulaLifecycleStatus;
  approval_evidence: string | null;
  verification_classes: FormulaVerificationClass[];
  amica_status: AmicaFindingClassification;
}

// ============================================================================
// §12.1 Welford Online Variance Accumulator
// ============================================================================

export interface WelfordState {
  count: number;
  mean: number;
  m2: number;
  min: number;
  max: number;
}

export interface WelfordSummary {
  count: number;
  mean: number;
  sampleVariance: number;
  populationVariance: number;
  sampleStdDev: number;
  populationStdDev: number;
  min: number;
  max: number;
}

export function createWelfordAccumulator(): WelfordState {
  return {
    count: 0,
    mean: 0,
    m2: 0,
    min: Infinity,
    max: -Infinity,
  };
}

/**
 * §12.1 Welford online update:
 * δ_n = x_n - μ_{n-1}
 * μ_n = μ_{n-1} + δ_n / n
 * M_{2,n} = M_{2,n-1} + δ_n * (x_n - μ_n)
 */
export function updateWelfordAccumulator(state: WelfordState, value: number): WelfordState {
  if (!Number.isFinite(value)) {
    throw new RangeError(`WELFORD_INVALID_INPUT: Non-finite observation (${String(value)})`);
  }
  const count = state.count + 1;
  const delta = value - state.mean;
  const mean = state.mean + delta / count;
  const delta2 = value - mean;
  const m2 = Math.max(0, state.m2 + delta * delta2);
  return {
    count,
    mean,
    m2,
    min: count === 1 ? value : Math.min(state.min, value),
    max: count === 1 ? value : Math.max(state.max, value),
  };
}

export function finalizeWelfordAccumulator(state: WelfordState): WelfordSummary {
  if (state.count === 0) {
    return {
      count: 0,
      mean: 0,
      sampleVariance: 0,
      populationVariance: 0,
      sampleStdDev: 0,
      populationStdDev: 0,
      min: 0,
      max: 0,
    };
  }
  const sampleVariance = state.count > 1 ? state.m2 / (state.count - 1) : 0;
  const populationVariance = state.m2 / state.count;
  return {
    count: state.count,
    mean: state.mean,
    sampleVariance,
    populationVariance,
    sampleStdDev: Math.sqrt(Math.max(0, sampleVariance)),
    populationStdDev: Math.sqrt(Math.max(0, populationVariance)),
    min: state.min,
    max: state.max,
  };
}

export function computeWelfordStats(values: readonly number[]): WelfordSummary {
  let state = createWelfordAccumulator();
  for (const v of values) {
    if (Number.isFinite(v)) {
      state = updateWelfordAccumulator(state, v);
    }
  }
  return finalizeWelfordAccumulator(state);
}

// ============================================================================
// §12.2 Scale-Dependent Numerical Tolerance
// ============================================================================

export type ToleranceUnit =
  | 'PRICE'
  | 'PROBABILITY'
  | 'MONETARY_USD'
  | 'MONETARY_UGX'
  | 'RATIO'
  | 'BPS';

export function getScaleDependentTolerance(
  unit: ToleranceUnit,
  referenceScale: number = 1
): number {
  const safeScale = Number.isFinite(referenceScale) ? Math.abs(referenceScale) : 1;
  switch (unit) {
    case 'PROBABILITY':
      return 1e-6;
    case 'RATIO':
      return 1e-6 * Math.max(1, safeScale);
    case 'BPS':
      return 1e-4;
    case 'MONETARY_USD':
      return Math.max(1e-4, 1e-7 * Math.max(1, safeScale));
    case 'MONETARY_UGX':
      return Math.max(1, 1e-6 * Math.max(1, safeScale));
    case 'PRICE':
    default:
      // Tick-relative precision: 1e-6 of price or 1e-8 absolute minimum
      return Math.max(1e-8, 1e-6 * Math.max(1e-4, safeScale));
  }
}

export function isApproximatelyEqual(
  a: number,
  b: number,
  unit: ToleranceUnit,
  referenceScale?: number
): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const scale = referenceScale ?? Math.max(Math.abs(a), Math.abs(b), 1);
  const tol = getScaleDependentTolerance(unit, scale);
  return Math.abs(a - b) <= tol;
}

// ============================================================================
// §12.3 Probability Validity
// ============================================================================

export interface ProbabilityValidationResult {
  valid: boolean;
  sum: number;
  sumDeviation: number;
  outOfRangeIndices: number[];
  reason: string | null;
}

export function validateProbabilityDistribution(
  probs: readonly number[],
  tolerance: number = 1e-4
): ProbabilityValidationResult {
  if (probs.length === 0) {
    return {
      valid: false,
      sum: 0,
      sumDeviation: 1,
      outOfRangeIndices: [],
      reason: 'EMPTY_PROBABILITY_VECTOR',
    };
  }
  const outOfRangeIndices: number[] = [];
  let sum = 0;
  for (let i = 0; i < probs.length; i++) {
    const p = probs[i];
    if (!Number.isFinite(p) || p < -1e-12 || p > 1 + 1e-12) {
      outOfRangeIndices.push(i);
    } else {
      sum += p;
    }
  }
  const sumDeviation = Math.abs(sum - 1);
  const valid = outOfRangeIndices.length === 0 && sumDeviation <= Math.max(1e-9, tolerance);
  let reason: string | null = null;
  if (outOfRangeIndices.length > 0) {
    reason = `PROBABILITY_OUT_OF_BOUNDS at indices [${outOfRangeIndices.join(', ')}]`;
  } else if (sumDeviation > Math.max(1e-9, tolerance)) {
    reason = `PROBABILITY_SUM_DEVIATION (${sum.toFixed(6)} !== 1.0 within ${tolerance})`;
  }
  return {
    valid,
    sum: Number(sum.toFixed(8)),
    sumDeviation: Number(sumDeviation.toFixed(8)),
    outOfRangeIndices,
    reason,
  };
}

// ============================================================================
// §12.4 Covariance Validity (Symmetry + Jacobi Eigenvalue PSD Check / Projection)
// ============================================================================

export interface CovarianceEigenDecomposition {
  eigenvalues: number[];
  eigenvectors: number[][]; // columns eigenvectors[row][k]
}

/**
 * Pure TypeScript cyclic Jacobi symmetric eigenvalue solver (n <= 64).
 * Computes exact orthonormal eigenbasis Σ V = V diag(λ).
 */
export function computeSymmetricJacobiEigen(
  matrix: readonly (readonly number[])[],
  maxSweeps: number = 50
): CovarianceEigenDecomposition {
  const n = matrix.length;
  if (n === 0) return { eigenvalues: [], eigenvectors: [] };

  const a: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => {
      const symmetricVal = 0.5 * ((matrix[i]?.[j] ?? 0) + (matrix[j]?.[i] ?? 0));
      return Number.isFinite(symmetricVal) ? symmetricVal : 0;
    })
  );
  const v: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i === j ? 1 : 0))
  );

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        maxOff = Math.max(maxOff, Math.abs(a[p][q]));
      }
    }
    if (maxOff <= 1e-13) break;

    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p][q];
        if (Math.abs(apq) <= 1e-15) continue;
        const app = a[p][p];
        const aqq = a[q][q];
        const tau = (aqq - app) / (2 * apq);
        const t =
          tau >= 0
            ? 1 / (tau + Math.sqrt(1 + tau * tau))
            : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        a[p][p] = app - t * apq;
        a[q][q] = aqq + t * apq;
        a[p][q] = 0;
        a[q][p] = 0;

        for (let r = 0; r < n; r++) {
          if (r === p || r === q) continue;
          const arp = a[r][p];
          const arq = a[r][q];
          a[r][p] = c * arp - s * arq;
          a[p][r] = a[r][p];
          a[r][q] = s * arp + c * arq;
          a[q][r] = a[r][q];
        }

        for (let r = 0; r < n; r++) {
          const vrp = v[r][p];
          const vrq = v[r][q];
          v[r][p] = c * vrp - s * vrq;
          v[r][q] = s * vrp + c * vrq;
        }
      }
    }
  }

  const pairs = Array.from({ length: n }, (_, k) => ({
    lambda: a[k][k],
    vec: v.map((row) => row[k]),
  })).sort((x, y) => y.lambda - x.lambda);

  const eigenvalues = pairs.map((p) => p.lambda);
  const eigenvectors: number[][] = Array.from({ length: n }, (_, row) =>
    pairs.map((p) => p.vec[row])
  );

  return { eigenvalues, eigenvectors };
}

export interface CovariancePsdValidation {
  valid: boolean;
  symmetric: boolean;
  minEigenvalue: number;
  maxEigenvalue: number;
  conditionNumber: number | null;
  reason: string | null;
}

export function validateCovariancePsd(
  matrix: readonly (readonly number[])[],
  tolerance: number = 1e-10
): CovariancePsdValidation {
  const n = matrix.length;
  if (n === 0) {
    return {
      valid: false,
      symmetric: false,
      minEigenvalue: 0,
      maxEigenvalue: 0,
      conditionNumber: null,
      reason: 'EMPTY_COVARIANCE_MATRIX',
    };
  }
  let symmetric = true;
  for (let i = 0; i < n; i++) {
    if (!matrix[i] || matrix[i].length !== n) {
      return {
        valid: false,
        symmetric: false,
        minEigenvalue: NaN,
        maxEigenvalue: NaN,
        conditionNumber: null,
        reason: 'NON_SQUARE_COVARIANCE_MATRIX',
      };
    }
    for (let j = 0; j < n; j++) {
      const val = matrix[i][j];
      if (!Number.isFinite(val)) {
        return {
          valid: false,
          symmetric: false,
          minEigenvalue: NaN,
          maxEigenvalue: NaN,
          conditionNumber: null,
          reason: `NON_FINITE_ENTRY_AT_(${i},${j})`,
        };
      }
      if (Math.abs(val - matrix[j][i]) > Math.max(tolerance, 1e-8 * Math.max(1, Math.abs(val)))) {
        symmetric = false;
      }
    }
  }

  const eigen = computeSymmetricJacobiEigen(matrix);
  const minEig = Math.min(...eigen.eigenvalues);
  const maxEig = Math.max(...eigen.eigenvalues);
  const scaleTol = tolerance * Math.max(1, Math.abs(maxEig));
  const psd = symmetric && minEig >= -scaleTol;
  const conditionNumber = minEig > 1e-12 ? Number((maxEig / minEig).toFixed(4)) : null;

  return {
    valid: psd,
    symmetric,
    minEigenvalue: minEig,
    maxEigenvalue: maxEig,
    conditionNumber,
    reason: !symmetric
      ? 'COVARIANCE_ASYMMETRIC'
      : minEig < -scaleTol
      ? `NEGATIVE_EIGENVALUE (${minEig.toExponential(3)} < -${scaleTol.toExponential(2)})`
      : null,
  };
}

export function projectCovariancePsd(
  matrix: readonly (readonly number[])[],
  minEigenFloor: number = 1e-10
): { projected: number[][]; repaired: boolean; minEigenvalueBefore: number; minEigenvalueAfter: number } {
  const n = matrix.length;
  if (n === 0) {
    return { projected: [], repaired: false, minEigenvalueBefore: 0, minEigenvalueAfter: 0 };
  }
  const eigen = computeSymmetricJacobiEigen(matrix);
  const minBefore = Math.min(...eigen.eigenvalues);
  if (minBefore >= minEigenFloor) {
    const clean = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (__, j) => 0.5 * (matrix[i][j] + matrix[j][i]))
    );
    return {
      projected: clean,
      repaired: false,
      minEigenvalueBefore: minBefore,
      minEigenvalueAfter: minBefore,
    };
  }
  const clipped = eigen.eigenvalues.map((l) => Math.max(minEigenFloor, l));
  const projected: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let sum = 0;
      for (let k = 0; k < n; k++) {
        sum += eigen.eigenvectors[i][k] * clipped[k] * eigen.eigenvectors[j][k];
      }
      projected[i][j] = sum;
      projected[j][i] = sum;
    }
  }
  return {
    projected,
    repaired: true,
    minEigenvalueBefore: minBefore,
    minEigenvalueAfter: Math.min(...clipped),
  };
}

// ============================================================================
// §12.5 Strict Clipping (Never Conceals Invalid/Overflow/Stale Inputs)
// ============================================================================

export function strictClip(x: number, minBound: number, maxBound: number, label = 'value'): number {
  if (!Number.isFinite(x)) {
    throw new RangeError(`CLIP_NON_FINITE_INPUT: Cannot clip non-finite ${label} (${String(x)})`);
  }
  if (!Number.isFinite(minBound) || !Number.isFinite(maxBound) || minBound > maxBound) {
    throw new RangeError(`CLIP_INVALID_BOUNDS: [${minBound}, ${maxBound}] for ${label}`);
  }
  return Math.min(Math.max(x, minBound), maxBound);
}

// ============================================================================
// §14 Versioned Master Mathematical Formula Registry
// ============================================================================

export const MASTER_FORMULA_REGISTRY: readonly FormulaRegistryRecord[] = [
  {
    formula_id: 'ATLAS-F-0101',
    formula_name: 'Simple and Logarithmic Price Returns',
    domain: '1. Price, Return, Candle & Normalisation',
    mathematical_expression: 'r_t = (P_t - P_{t-1})/P_{t-1}; l_t = ln(P_t / P_{t-1}); P_t = P_0 * prod(1+r_j); l_{1:T} = sum(l_t)',
    variable_definitions: { P_t: 'Observation price at bar t', r_t: 'Simple return', l_t: 'Logarithmic return' },
    input_units: 'Price (quote currency per unit, strictly > 0)',
    output_units: 'Dimensionless return fraction',
    assumptions: ['Strictly positive prices', 'No missing/NaN timestamps', 'Consistent price basis (close/mid)'],
    parameter_definitions: {},
    parameter_estimation_method: 'Direct deterministic observation',
    calibration_dataset: 'All OHLCV feeds',
    calibration_window: 'Bar-by-bar',
    lookahead_policy: 'Strictly causal (t depends only on t-1 and t)',
    missing_data_policy: 'Returns null/flagged invalid if P_{t-1} <= 0 or non-finite',
    numerical_stability_policy: 'Reject P <= 0; guard log(0) and division by zero',
    implementation_path: 'src/domain/quantAnalytics.ts',
    reference_implementation: 'computeSimpleReturn / computeLogReturn / computeCompoundPrice',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Compound log return equals log(P_T / P_0)'],
    validation_results: 'Deterministic identity verified across unit tests',
    known_limitations: 'Simple returns are not time-additive; log returns are not portfolio-weight-additive.',
    version: '1.0.0',
    lifecycle_status: 'UNIT_TESTED',
    approval_evidence: 'Verified in src/domain/masterFormulaRegister.test.ts',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'DIMENSIONAL_CORRECTNESS', 'NUMERICAL_CORRECTNESS'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0102',
    formula_name: 'Canonical OHLC Candle Geometry & Close Location',
    domain: '1. Price, Return, Candle & Normalisation',
    mathematical_expression: 'Range=H-L; Body=|C-O|; UpperWick=H-max(O,C); LowerWick=min(O,C)-L; CloseLocation=(C-L)/(H-L)',
    variable_definitions: { O: 'Open', H: 'High', L: 'Low', C: 'Close' },
    input_units: 'Price (> 0)',
    output_units: 'Price delta & dimensionless ratios in [0, 1]',
    assumptions: ['H >= max(O,C) and L <= min(O,C)'],
    parameter_definitions: {},
    parameter_estimation_method: 'Deterministic algebraic partition',
    calibration_dataset: 'OHLCV closed bars',
    calibration_window: 'Single bar t',
    lookahead_policy: 'Strictly closed bar t',
    missing_data_policy: 'Zero-range bars (H === L) explicitly set ratios to 0 without dividing by zero',
    numerical_stability_policy: 'MCDE_EPSILON zero-range guard; conservation check body + upper + lower == range',
    implementation_path: 'src/domain/quantAnalytics.ts & src/domain/mcdeEngine.ts',
    reference_implementation: 'computeCandleGeometry / decomposeCandleSeriesCausal',
    unit_tests: ['src/domain/mcdeEngine.test.ts', 'src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Body + UpperWick + LowerWick === Range for valid OHLC'],
    validation_results: 'Verified zero-range safety and partition conservation',
    known_limitations: 'Requires intrabar tick data to distinguish intra-candle path ordering.',
    version: '1.0.0',
    lifecycle_status: 'UNIT_TESTED',
    approval_evidence: 'Verified in mcdeEngine & formula tests',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'NUMERICAL_CORRECTNESS', 'IMPLEMENTATION_CORRECTNESS'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0103',
    formula_name: 'Training-Scoped Normalisation (Z, RobustZ/MAD, MinMax, Rank)',
    domain: '1. Price, Return, Candle & Normalisation',
    mathematical_expression: 'Z=(X-mu)/sigma; RobustZ=(X-Med)/(1.4826*MAD); X_mm=(X-min)/(max-min); X_rank=rank(X)/N',
    variable_definitions: { MAD: 'Median(|X - Median(X)|)', '1.4826': 'Gaussian consistency constant for MAD' },
    input_units: 'Arbitrary numeric feature',
    output_units: 'Dimensionless normalized score',
    assumptions: ['Fitting parameters estimated strictly on training/past window only'],
    parameter_definitions: { epsilon: '1e-12 zero-scale guard' },
    parameter_estimation_method: 'Training window / causal rolling buffer',
    calibration_dataset: 'Training feature folds',
    calibration_window: 'Rolling causal window N',
    lookahead_policy: 'Training-window fit only; zero future fold normalization parameters',
    missing_data_policy: 'Drop non-finite elements before computing statistics',
    numerical_stability_policy: 'Explicit 0 return + insufficient dispersion guard when scale <= 1e-12',
    implementation_path: 'src/domain/quantAnalytics.ts',
    reference_implementation: 'computeStandardZScore / computeRobustZScore / computeMinMaxNormalized / computeFractionalRank',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Training-fitted scaler applied OOS preserves zero leakage'],
    validation_results: 'Verified scale-invariant robustness',
    known_limitations: 'MinMax is sensitive to extreme outliers outside training support.',
    version: '1.0.0',
    lifecycle_status: 'UNIT_TESTED',
    approval_evidence: 'Unit-tested in masterFormulaRegister.test.ts',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'CALIBRATION_VALIDITY', 'NUMERICAL_CORRECTNESS'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0201',
    formula_name: 'Causal Swing Confirmation & Rolling High/Low Extremes',
    domain: '2. Market Structure & Price Action',
    mathematical_expression: 'SwingHigh_t = 1(H_t = max(H_{t-k..t+k})) stamped at confirmation t+k; RollingHigh_t = max(H_{t-k+1..t})',
    variable_definitions: { k: 'Symmetric pivot half-window (bars)', confirmedAtBarIndex: 't + k causal visibility bar' },
    input_units: 'High/Low price series',
    output_units: 'Price level & causal confirmation index',
    assumptions: ['Symmetric pivot at bar t is hidden until bar t + k closes'],
    parameter_definitions: { symmetricWindowK: 'Pivot radius k >= 1' },
    parameter_estimation_method: 'Deterministic causal streaming filter',
    calibration_dataset: 'OHLC bars [0..t]',
    calibration_window: '2k+1 trailing for confirmed pivot; k trailing for rolling high/low',
    lookahead_policy: 'Zero look-ahead: swing stamped with confirmedAtBarIndex = t + k',
    missing_data_policy: 'Skips non-finite bars',
    numerical_stability_policy: 'No future indexing past confirmation bar',
    implementation_path: 'src/domain/smcStructureEngine.ts',
    reference_implementation: 'detectSwingPointsStrict / computeRollingExtrema',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Appending future bars never changes already-confirmed pivots at index <= T - k'],
    validation_results: 'Causal confirmation invariant verified',
    known_limitations: 'Symmetric swings inherently lag by k bars.',
    version: '1.0.0',
    lifecycle_status: 'UNIT_TESTED',
    approval_evidence: 'AMICA look-ahead audit passed',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'OPERATIONAL_VALIDITY'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0203',
    formula_name: 'Wilder Smoothing RSI, TR, +DM/-DM, DI+/DI-, DX, ADX & ATR',
    domain: '2. Market Structure & Volatility',
    mathematical_expression: 'WilderAvg(X,n)_t = ((n-1)*W_{t-1} + X_t)/n; ATR_n = WilderAvg(TR,n); ADX = WilderAvg(DX,n)',
    variable_definitions: { TR_t: 'True Range', '+DM/-DM': 'Directional movements', ADX: 'Average Directional Index' },
    input_units: 'OHLC prices',
    output_units: 'ATR in price units; ATR%, DI+, DI-, DX, ADX, RSI in [0,100]',
    assumptions: ['Initial seeded by arithmetic mean of first n periods; NOT ordinary 2/(n+1) EMA'],
    parameter_definitions: { period: 'Default n = 14 bars' },
    parameter_estimation_method: 'Exact Wilder recursive recurrence',
    calibration_dataset: 'OHLC closed candles',
    calibration_window: 'Minimum n+1 bars for seeded Wilder state',
    lookahead_policy: 'Strictly causal',
    missing_data_policy: 'Explicit neutral/zero handling for flat candles',
    numerical_stability_policy: 'Zero denominator guard on DI+ + DI- and ATR',
    implementation_path: 'src/domain/quantAnalytics.ts & src/domain/soiEngine.ts',
    reference_implementation: 'computeWilderAverageSeries / computeRsi14 / computeDirectionalMovementSeries',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Wilder smoothing alpha=1/n distinct from EMA alpha=2/(n+1)'],
    validation_results: 'AMICA corrected simple-SMA RSI & SMA SOI ATR to Wilder smoothing',
    known_limitations: 'Warmup requires >= 2*n bars for ADX stabilization.',
    version: '1.1.0',
    lifecycle_status: 'CALIBRATED',
    approval_evidence: 'AMICA fix applied & unit tested',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'IMPLEMENTATION_CORRECTNESS', 'NUMERICAL_CORRECTNESS'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0205',
    formula_name: 'Fair Value Gap (FVG) Geometry & Operational Order-Block Distance',
    domain: '2. Market Structure & Price Action',
    mathematical_expression: 'BullFVG = 1(L_t > H_{t-2}); Fill_t = clip((b - P_t)/(b - a), 0, 1); OB = [L_c, O_c] heuristic',
    variable_definitions: { a: 'Gap lower price', b: 'Gap upper price', OB: 'Operational originating candle zone' },
    input_units: 'Price & ATR',
    output_units: 'Boolean indicator, ATR-normalized strength, clip fill ratio in [0,1]',
    assumptions: ['Geometric definition only; not proof that a gap will fill or of institutional positioning'],
    parameter_definitions: { ruleVersion: 'Versioned originating candle rule' },
    parameter_estimation_method: 'Operational heuristic rule requiring empirical OOS validation',
    calibration_dataset: 'Instrument-specific OHLC',
    calibration_window: '3-bar FVG / structural lookback',
    lookahead_policy: 'Causal evaluated at bar t close',
    missing_data_policy: 'Zero width guarded against division by zero',
    numerical_stability_policy: 'ATR floor 1e-9; bounded clip [0, 1]',
    implementation_path: 'src/domain/smcStructureEngine.ts',
    reference_implementation: 'computeFvgFillFraction / evaluateOrderBlockDistanceAndPenetration',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Fill fraction bounded in [0, 1] for finite prices'],
    validation_results: 'Heuristic definitions explicitly tagged; zero self-approval',
    known_limitations: 'Operational price-action heuristics have no universal physical law; require OOS statistical testing per symbol/TF.',
    version: '1.0.0',
    lifecycle_status: 'IMPLEMENTED',
    approval_evidence: 'Bounded at IMPLEMENTED per §2.6/§14.1 (unvalidated heuristic)',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'NUMERICAL_CORRECTNESS'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0301',
    formula_name: 'Microstructure Spread, MicroPrice, Weighted OBI^(K) & Execution Shortfall',
    domain: '3. Market Microstructure & Execution',
    mathematical_expression: 'MicroPrice=(Ask*Q_bid+Bid*Q_ask)/(Q_bid+Q_ask); Slippage_bps=10^4*Dir*(P_exec-P_ref)/P_ref; EffSpread=2*Dir*(P_exec-Mid)',
    variable_definitions: { Direction: '+1 for BUY, -1 for SELL', OBI_K: 'Depth-weighted K-level order-book imbalance' },
    input_units: 'Prices, Depth Quantities, Direction (+1/-1), Fees in USD',
    output_units: 'USD cost, bps, ratios in [0, 1] or [-1, 1]',
    assumptions: ['Unified Direction convention (+1 BUY, -1 SELL)', 'Aggressor flow provenance tagged REPORTED vs ESTIMATED_TICK_RULE'],
    parameter_definitions: { Y: 'Almgren-Chriss impact constant (empirically estimated)' },
    parameter_estimation_method: 'Direct accounting identity / fill reconciliation',
    calibration_dataset: 'L1/L2 snapshots & OMS fill ledger',
    calibration_window: 'Execution interval',
    lookahead_policy: 'Uses decision-time MidPrice_decision before fill',
    missing_data_policy: 'Falls back to arithmetic midpoint when depth sum == 0; marks flow ESTIMATED when tick rule used',
    numerical_stability_policy: 'Guarded positive denominators on Spread, ReferencePrice, SubmittedQty',
    implementation_path: 'src/domain/quantAnalytics.ts & src/domain/mccTelemetry.ts',
    reference_implementation: 'computeQuoteMetrics / computeWeightedOrderBookImbalance / computeExecutionQualityMetrics',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['OBI in [-1, 1]; EffectiveSpread sign symmetry across BUY(+1) and SELL(-1)'],
    validation_results: 'Verified zero double-counting in TotalTradingCost reconciliation',
    known_limitations: 'Square-root impact parameter Y depends on instrument, venue, and participation regime.',
    version: '1.1.0',
    lifecycle_status: 'CALIBRATED',
    approval_evidence: 'AMICA signed-direction & cost-ledger reconciliation verified',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'DIMENSIONAL_CORRECTNESS', 'OPERATIONAL_VALIDITY'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0501',
    formula_name: 'Descriptive Statistics, EWMA (N_eff), Calendar Volatility, OLS/Ridge & PCA',
    domain: '5. Statistical & Quantitative Intelligence',
    mathematical_expression: 's^2=sum(X-mean)^2/(N-1); ExcessKurtosis=Kurtosis_Pearson-3; N_eff=1/sum(w_i^2); beta_Ridge=(X^T X + lambda I)^-1 X^T y',
    variable_definitions: { Kurtosis: 'Pearson 4th standardized moment (Normal = 3)', N_eff: 'Effective sample size' },
    input_units: 'Dimensionless returns/features',
    output_units: 'Variance, Pearson/Excess Kurtosis, N_eff, regression betas, PCA variance ratios',
    assumptions: ['Calendar K matches instrument trading schedule (365/yr Crypto vs 252/yr Equities/FX)', 'PCA/Ridge fit inside training folds only'],
    parameter_definitions: { lambda: 'EWMA decay or Ridge penalty >= 0' },
    parameter_estimation_method: 'Welford/unbiased moment estimators & linear solver',
    calibration_dataset: 'Training window time series',
    calibration_window: 'Trailing window N >= 20 for higher moments',
    lookahead_policy: 'Training folds only for PCA & Ridge',
    missing_data_policy: 'Filter non-finite values; require N >= 4 for kurtosis',
    numerical_stability_policy: 'Welford single-pass numerical stability + Ridge diagonal regularization',
    implementation_path: 'src/domain/quantAnalytics.ts & src/domain/formulaRegistry.ts',
    reference_implementation: 'computeDescriptiveStats / computeEwmaStats / barsPerYearForAsset / fitOlsAndRidgeRegression / computePcaDecomposition',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Pearson Kurtosis of uniform/normal vs ExcessKurtosis == Kurtosis - 3'],
    validation_results: 'AMICA separated Pearson vs Excess kurtosis and fixed Crypto/Equity calendar factors',
    known_limitations: 'Variance ratio annualisation sqrt(K) assumes i.i.d. returns; fails under autocorrelation/jumps.',
    version: '1.1.0',
    lifecycle_status: 'UNIT_TESTED',
    approval_evidence: 'Unit-tested in masterFormulaRegister.test.ts',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'STATISTICAL_VALIDITY', 'NUMERICAL_CORRECTNESS'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0701',
    formula_name: 'Portfolio Risk Contribution, Shrinkage PSD Covariance, Drawdown, CVaR/CDaR & Sizing',
    domain: '7. Portfolio Intelligence & 8. Risk Guardian',
    mathematical_expression: 'Sigma_LW PSD-verified; RC_i = w_i*(Sigma w)_i/sigma_p; DD_t=(Peak_t-E_t)/Peak_t; CVaR=min_eta(eta + E[(L-eta)+]/(1-a))',
    variable_definitions: { MRC_i: 'Marginal Risk Contribution', HHI: 'Weight Herfindahl index', LossPerUnit: '|Entry-Stop|*Mult + Cost' },
    input_units: 'Weights, positive loss convention L = -R, USD equity/margin',
    output_units: 'Positive loss CVaR/CDaR, contract units, leverage, HWM drawdown',
    assumptions: ['Consistent positive-loss convention for VaR/CVaR/CDaR', 'Contract multiplier & costs explicit'],
    parameter_definitions: { alpha: '0.95 or 0.99 tail quantile', kellyMultiplier: 'Fractional cap <= 0.25' },
    parameter_estimation_method: 'Ledoit-Wolf oracle shrinkage + Jacobi eigenvalue PSD check + Rockafellar-Uryasev optimization',
    calibration_dataset: 'Aligned multi-asset return matrix & equity ledger',
    calibration_window: 'Training window + rolling fill ledger',
    lookahead_policy: 'Strictly trailing aligned returns & realized fills',
    missing_data_policy: 'Eigen-floor projection >= 1e-10 if empirical matrix near-singular',
    numerical_stability_policy: 'Jacobi eigensolver verifies x^T Sigma x >= 0 and repairs negative eigenvalues',
    implementation_path: 'src/domain/portfolioSizing.ts & src/domain/mccTelemetry.ts',
    reference_implementation: 'computeLedoitWolfShrinkageCovariance / computePortfolioRiskContributions / computeRockafellarUryasevCVaR / computeEquityDrawdownSeries / computeContractPositionSize',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts', 'src/domain/mccTelemetry.test.ts'],
    property_tests: ['sum(RC_i) === sigma_p; Sigma_LW minEigenvalue >= 0; High-Water Mark monotonic non-decreasing'],
    validation_results: 'AMICA added PSD repair, multi-horizon covariance, HWM drawdown, and contract sizing',
    known_limitations: 'Full Kelly remains blocked; weight HHI does not capture factor correlation (use PCR_i instead).',
    version: '1.1.0',
    lifecycle_status: 'CALIBRATED',
    approval_evidence: 'Integrated into Financial Command & Risk Guardian',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'NUMERICAL_CORRECTNESS', 'RISK_VALIDITY'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-0901',
    formula_name: 'Probability Calibration (Platt/PAVA/ECE/Brier/LogLoss), PSR, DSR, CSCV PBO, Purging & c_R',
    domain: '9. ML Calibration & 10. Quantitative Validation',
    mathematical_expression: 'PSR(SR*)=Phi((SR_hat-SR*)sqrt(T-1)/sqrt(1-g3*SR+((g4-1)/4)*SR^2)); c_R=ExpCost/ExpGrossProfit (ExpGrossProfit > 0)',
    variable_definitions: { SR_hat: 'Native-frequency non-annualised Sharpe', g4: 'Pearson kurtosis', c_R: 'Friction ratio' },
    input_units: 'Native per-bar returns, calibrated probabilities in [0,1], USD costs',
    output_units: 'Probability / ratio in [0, 1]',
    assumptions: ['PSR/DSR strictly use non-annualised Sharpe & Pearson kurtosis', 'CSCV evaluates C(S, S/2) combinatorially', 'Never divide c_R by <= 0 profit'],
    parameter_definitions: { S: 'CSCV even partition count >= 6', embargoMs: 'Purge exclusion period' },
    parameter_estimation_method: 'Out-of-sample cross-validation & block bootstrap',
    calibration_dataset: 'Historical trade & bar validation series',
    calibration_window: 'Out-of-sample walk-forward folds with purge/embargo',
    lookahead_policy: 'Training labels overlapping test [t_start, t_end] purged + embargoed',
    missing_data_policy: 'PSI & validation reject insufficient samples (< 20 obs) explicitly without returning false NOMINAL',
    numerical_stability_policy: 'Separate CostToRisk when expected gross profit <= 0; logLoss probability clip [1e-12, 1-1e-12]',
    implementation_path: 'src/domain/tradingIntelligence.ts',
    reference_implementation: 'computeProbabilisticSharpeRatio / computeDeflatedSharpeRatio / computeCscvPbo / computePsi / applyPurgedWalkForwardSplit / computeTradingFrictionRatios',
    unit_tests: ['src/domain/tradingIntelligence.test.ts', 'src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Annualised Sharpe rejected by PSR guard unless native scale; CostToRisk valid even on <= 0 gross profit'],
    validation_results: 'AMICA fixed PSI small-sample false-NOMINAL and exported full §9-§10 suite',
    known_limitations: 'Research gates (DSR>=0.95, c_R<=0.10) are governance heuristics, not profit guarantees.',
    version: '1.1.0',
    lifecycle_status: 'OUT_OF_SAMPLE_VALIDATED',
    approval_evidence: 'Verified in OOS statistical validation & L0->L1 research gate',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'STATISTICAL_VALIDITY', 'CALIBRATION_VALIDITY'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-1101',
    formula_name: 'DST-Aware Exchange Calendar (IANA) & Market Session Progress',
    domain: '11. Market-Session & Time Mathematics',
    mathematical_expression: 't_UTC = t_local - Offset(t); SessionProgress = (t - t_open)/(t_close - t_open); SessionReturn = P_t/P_open - 1',
    variable_definitions: { Offset: 'Dynamic IANA timezone offset accounting for GMT/BST and EST/EDT' },
    input_units: 'UTC epoch ms, IANA timezone string',
    output_units: 'EAT (UTC+3) & UTC timestamps, progress fraction [0, 1]',
    assumptions: ['Exchange sessions anchored in local exchange timezones (Europe/London, America/New_York, Asia/Tokyo) and projected dynamically to EAT'],
    parameter_definitions: {},
    parameter_estimation_method: 'Pure ECMAScript Intl.DateTimeFormat IANA offset resolution',
    calibration_dataset: 'UTC system timestamps across winter/summer DST transitions',
    calibration_window: 'Continuous UTC clock',
    lookahead_policy: 'Deterministic calendar evaluation',
    missing_data_policy: 'Defaults invalid timestamps cleanly to UTC epoch',
    numerical_stability_policy: 'Progress safely clamped when SessionDuration > 0',
    implementation_path: 'src/domain/gmosCalendar.ts',
    reference_implementation: 'getIanaTimezoneOffsetMinutes / evaluateGmosSessionWindow / computeSessionProgressAndReturn',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['London-NY overlap shifts cleanly by 1h in EAT across UK/US DST transitions'],
    validation_results: 'AMICA eliminated hardcoded static London/NY UTC+3 winter/summer drift',
    known_limitations: 'Public exchange holiday closures require external holiday calendar feed beyond DST.',
    version: '1.1.0',
    lifecycle_status: 'CALIBRATED',
    approval_evidence: 'Verified across Jan EST/GMT & Jul EDT/BST boundary unit tests',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'OPERATIONAL_VALIDITY'],
    amica_status: 'ACCEPTABLE',
  },
  {
    formula_id: 'ATLAS-F-1201',
    formula_name: 'Welford Single-Pass Variance, Scale Tolerances, Simplex & Jacobi PSD Covariance Repair',
    domain: '12. Numerical & Computational Integrity',
    mathematical_expression: 'delta_n=x_n-mu_{n-1}; M2_n=M2_{n-1}+delta_n(x_n-mu_n); Sigma_PSD = V diag(max(lambda_k, eps)) V^T',
    variable_definitions: { M2_n: 'Welford central sum of squares', Sigma_PSD: 'Projected Positive Semi-Definite matrix' },
    input_units: 'Finite scalars, probability vectors, symmetric covariance matrices',
    output_units: 'Stable variance, PSD matrices with min(lambda) >= 1e-10',
    assumptions: ['Inputs checked finite prior to accumulation; symmetric covariance input'],
    parameter_definitions: { minEigenFloor: '1e-10 spectral floor' },
    parameter_estimation_method: 'Online Welford recurrence & cyclic Jacobi symmetric eigendecomposition',
    calibration_dataset: 'Streaming fills, equity ledgers, and multi-asset return matrices',
    calibration_window: 'Online incremental',
    lookahead_policy: 'Strictly causal online update',
    missing_data_policy: 'strictClip and Welford throw RangeError on NaN/Infinity rather than silent clamping',
    numerical_stability_policy: 'Avoids catastrophic cancellation at 1e9+ offset magnitudes',
    implementation_path: 'src/domain/formulaRegistry.ts',
    reference_implementation: 'computeWelfordStats / isApproximatelyEqual / validateProbabilityDistribution / validateCovariancePsd / projectCovariancePsd / strictClip',
    unit_tests: ['src/domain/masterFormulaRegister.test.ts'],
    property_tests: ['Projected matrix passes validateCovariancePsd; simplex sums to 1 within tolerance'],
    validation_results: 'Verified Welford precision at 1e9 offset and non-PSD Jacobi spectral projection',
    known_limitations: 'Cyclic Jacobi solver targets matrices of dimension n <= 64.',
    version: '1.0.0',
    lifecycle_status: 'UNIT_TESTED',
    approval_evidence: 'Unit-tested in masterFormulaRegister.test.ts',
    verification_classes: ['MATHEMATICAL_CORRECTNESS', 'NUMERICAL_CORRECTNESS', 'IMPLEMENTATION_CORRECTNESS'],
    amica_status: 'ACCEPTABLE',
  },
];

export interface FormulaRegistrySummary {
  totalRegistered: number;
  byLifecycleStatus: Record<FormulaLifecycleStatus, number>;
  byAmicaStatus: Record<AmicaFindingClassification, number>;
  unapprovedHeuristicsCount: number;
  allRequiredFieldsPresent: boolean;
  verifiedAtUtc: string;
}

export function summarizeFormulaRegistry(
  nowIso: string = new Date().toISOString()
): FormulaRegistrySummary {
  const byLifecycleStatus: Record<FormulaLifecycleStatus, number> = {
    PROPOSED: 0,
    SPECIFIED: 0,
    IMPLEMENTED: 0,
    UNIT_TESTED: 0,
    CALIBRATED: 0,
    OUT_OF_SAMPLE_VALIDATED: 0,
    SHADOW: 0,
    APPROVED: 0,
    SUSPENDED: 0,
    DEPRECATED: 0,
  };
  const byAmicaStatus: Record<AmicaFindingClassification, number> = {
    MATHEMATICALLY_INCORRECT: 0,
    IMPLEMENTATION_ERROR: 0,
    CALIBRATION_ERROR: 0,
    STATISTICALLY_UNSUPPORTED: 0,
    NUMERICALLY_UNSTABLE: 0,
    DATA_INVALIDITY: 0,
    ACCEPTABLE: 0,
  };

  let allRequiredFieldsPresent = true;
  for (const r of MASTER_FORMULA_REGISTRY) {
    byLifecycleStatus[r.lifecycle_status] += 1;
    byAmicaStatus[r.amica_status] += 1;
    if (
      !r.formula_id ||
      !r.formula_name ||
      !r.domain ||
      !r.mathematical_expression ||
      !r.implementation_path ||
      !r.version
    ) {
      allRequiredFieldsPresent = false;
    }
  }

  return {
    totalRegistered: MASTER_FORMULA_REGISTRY.length,
    byLifecycleStatus,
    byAmicaStatus,
    unapprovedHeuristicsCount: byLifecycleStatus.IMPLEMENTED,
    allRequiredFieldsPresent,
    verifiedAtUtc: nowIso,
  };
}
