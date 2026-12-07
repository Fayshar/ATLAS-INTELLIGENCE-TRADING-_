# ATLAS Master System Flowcharts (Sections 9.1–9.7)

Canonical system flowcharts preserved verbatim from `ATLAS_Master_System_Skeleton` (Pages 11–14).

---

## 9.1 Master System Flow

```mermaid
flowchart TD
  A([SYSTEM START]) --> B[Initialise ATLAS]
  B --> C[Verify Configuration]
  C --> D[Verify Security and Permissions]
  D --> E{System Healthy?}
  E -- No --> F[Safe State]
  F --> G[Alert Owner]
  G --> H([Halt New Trading])
  E -- Yes --> I[Acquire Market Data]
  I --> J[Validate Data]
  J --> K{Data Valid?}
  K -- No --> L[Reject New Opportunities]
  L --> I
  K -- Yes --> M[Market Intelligence]
  M --> N[Analytical Core]
  N --> O[Strategy Discovery]
  O --> P[Strategy Arbitration]
  P --> Q{Valid Opportunity?}
  Q -- No --> R[WAIT / NO-TRADE]
  R --> I
  Q -- Yes --> S[Portfolio Intelligence]
  S --> T[Risk Guardian]
  T --> U{Authorised?}
  U -- No --> V[Record Rejection]
  V --> I
  U -- Yes --> W[Execution Engine]
  W --> X[Broker Reconciliation]
  X --> Y{State Verified?}
  Y -- No --> Z[Protective State and Alert]
  Z --> I
  Y -- Yes --> AA[Performance Attribution]
  AA --> AB[Learning Engine]
  AB --> AC[Shadow Research]
  AC --> I
```

## 9.2 Market Intelligence Flow

```mermaid
flowchart TD
  A[Market Data] --> B[Data Quality]
  B --> C[Instrument Identification]
  C --> D[Market Structure]
  D --> E[Auction Analysis]
  E --> F[Liquidity Analysis]
  F --> G[Volume and Order Flow]
  G --> H[Volatility and Regime]
  H --> I[Session Intelligence]
  I --> J[Fundamental Intelligence]
  J --> K[Event Intelligence]
  K --> L[Intermarket Intelligence]
  D --> M[Unified Market State]
  E --> M
  F --> M
  G --> M
  H --> M
  I --> M
  J --> M
  K --> M
  L --> M
  M --> N[Analytical Core]
  N --> O[Market Assessment]
  O --> P[Strategy Engine]
```

## 9.3 Opportunity and Strategy Flow

```mermaid
flowchart TD
  A[Unified Market State] --> B[Strategy Discovery]
  B --> C[Strategy Registry]
  C --> D{Strategy Approved for Environment?}
  D -- No --> E[Research or Reject]
  D -- Yes --> F[Generate Candidate]
  F --> G[Evidence Evaluation]
  G --> H[Probability Assessment]
  H --> I[Uncertainty Assessment]
  I --> J[Expected Net Value]
  J --> K[Execution Feasibility]
  K --> L{Hard Eligibility Gates Pass?}
  L -- No --> M[Reject Candidate]
  L -- Yes --> N[Strategy Arbitration]
  N --> O{Acceptable Candidate?}
  O -- No --> P[WAIT / NO-TRADE]
  O -- Yes --> Q[Portfolio Assessment]
  Q --> R[Risk Guardian]
```

## 9.4 Risk Authorization Flow

```mermaid
flowchart TD
  A[Candidate Received] --> B[Authenticate Request]
  B --> C[Verify Account and Environment]
  C --> D[Verify Strategy Approval]
  D --> E[Verify Market Data]
  E --> F[Verify Portfolio State]
  F --> G[Calculate Risk]
  G --> H[Check Hard Limits]
  H --> I[Check Kill Switch]
  I --> J[Check Autonomy Permission]
  J --> K{All Checks Pass?}
  K -- No --> L[DENY]
  L --> M[Audit Denial]
  K -- Yes --> N[Generate Authorization Token]
  N --> O[Bind Token Scope]
  O --> P[Sign and Record Token]
  P --> Q[Execution Verification]
```

## 9.5 Execution Flow

```mermaid
flowchart TD
  A[Authorized Candidate] --> B[Verify Token]
  B --> C{Token Valid?}
  C -- No --> D[Reject Order]
  C -- Yes --> E[Verify Broker]
  E --> F[Validate Order]
  F --> G{Order Valid?}
  G -- No --> H[Reject and Record]
  G -- Yes --> I[Consume Token]
  I --> J[Create Order Intent]
  J --> K[Submit Order]
  K --> L[Track Broker Response]
  L --> M{Response Known?}
  M -- No --> N[UNKNOWN_PENDING_RECONCILIATION]
  N --> O[Block Duplicate Submission]
  O --> P[Query Broker State]
  M -- Yes --> P
  P --> Q{Broker State Verified?}
  Q -- No --> R[Protective State]
  R --> S[Alert Owner]
  Q -- Yes --> T[Process Fills]
  T --> U[Update Positions]
  U --> V[Reconcile Account]
  V --> W[Record Final State]
```

## 9.6 Learning and Adaptation Flow

```mermaid
flowchart TD
  A[Collect Results] --> B[Performance Attribution]
  B --> C[Detect Degradation]
  C --> D{Research Required?}
  D -- No --> A
  D -- Yes --> E[Generate Hypothesis]
  E --> F[Create Candidate Version]
  F --> G[Historical Validation]
  G --> H[Walk-Forward Validation]
  H --> I[Robustness and Stress Testing]
  I --> J{Validation Passed?}
  J -- No --> K[Reject Candidate]
  K --> L[Archive Results]
  J -- Yes --> M[Shadow Evaluation]
  M --> N{Shadow Passed?}
  N -- No --> K
  N -- Yes --> O[Independent Approval]
  O --> P{Approved?}
  P -- No --> Q[Retain Existing Baseline]
  P -- Yes --> R[Register Approved Version]
  R --> S[Controlled Deployment]
  S --> A
```

## 9.7 System Failure and Recovery Flow

```mermaid
flowchart TD
  A[Failure Detected] --> B[Classify Failure]
  B --> C{Critical Failure?}
  C -- No --> D[Apply Local Recovery]
  D --> E[Verify Recovery]
  E --> F{Recovered?}
  F -- Yes --> G[Resume Permitted Operations]
  F -- No --> H[Escalate]
  C -- Yes --> I[Restrict New Trading]
  I --> J[Activate Protective Controls]
  J --> K[Preserve Logs and State]
  K --> L[Notify Owner]
  L --> M[Investigate Root Cause]
  M --> N[Reconcile External State]
  N --> O[Verify Security and Integrity]
  O --> P[Recovery Approval]
  P --> Q{Approved?}
  Q -- No --> R[Remain Halted]
  Q -- Yes --> S[Controlled Restart]
```
