# Fintech Wallet & Ledger API Automation Suite
![Fintech API & Performance CI](https://github.com/rv-kautkar/fintech-api-automation-suite/actions/workflows/api-ci.yml/badge.svg)
TypeScript backend quality engineering suite built with Playwright (`APIRequestContext`), Zod schema contracts, SQLite ledger verification, OWASP API security checks, and Grafana k6 load testing.

To prevent CI flakiness from public sandbox APIs rate-limiting GitHub Actions runners, this repository includes a self-hosted Express + SQLite wallet ledger service (`mock-api/`) that stores monetary values in integer minor units (paise/cents) to eliminate floating-point drift. Playwright boots it automatically via `webServer` before tests run.

## Test Coverage

- **Transfer & Reversal Flows (`tests/functional/`)** — End-to-end login, balance check, wallet-to-wallet transfer, receipt lookup, reversal/refund, double-reversal guard (`409`), and self-transfer rejection.
- **Contract & OpenAPI Validation (`tests/contract/`)** — Runtime Zod validation for auth, wallet balances, transaction receipts, pagination metadata, standardized errors, and route coverage against `mock-api/openapi.yaml`.
- **OWASP API Security (`tests/security/`)** — Missing/expired/forged JWTs (`401`), cross-account IDOR/BOLA (`403` across wallets, debits, receipts, reversals, and statement exports), malformed JSON (`400`), non-JSON `Content-Type` (`415`), decimal precision/injection fuzzing, security headers, financial PII log masking (`Authorization`, `password`, `accountNumber`), and FX endpoint rate limiting (`429`).
- **Ledger Integrity, Idempotency & Concurrency (`tests/advanced/`)** — Direct SQLite minor-unit balance verification and immutable reversal audit trails, `Idempotency-Key` duplicate debit prevention, 10-request `Promise.all` double-spend protection, `202 Accepted` async statement export polling, and ledger pagination boundaries.
- **Performance Gates (`performance/k6/`)** — Smoke, Load, and Spike profiles enforcing `p(95) < 300ms` and `< 1%` error rate with an HTML performance summary report.

## Tech Stack

- **Language & Runner:** TypeScript, Playwright Test
- **Contracts & Data:** Zod, `@faker-js/faker`
- **Target Ledger Service:** Express, JWT, Helmet, `express-rate-limit`, `sql.js` (SQLite)
- **Performance:** Grafana k6
- **CI & Containers:** GitHub Actions, Docker Compose

## Repository Structure

```text
fintech-api-automation-suite/
├── .github/workflows/api-ci.yml         # Typecheck, Playwright API suites, k6 SLA gate
├── mock-api/
│   ├── src/database.ts                  # SQLite ledger (wallets, transactions, idempotency, jobs)
│   ├── src/server.ts                    # Express fintech REST API
│   └── openapi.yaml                     # OpenAPI 3.0 contract reference
├── src/
│   ├── builders/transferFactory.ts      # Faker transfer payloads & negative fuzz cases
│   ├── client/ApiClient.ts              # HTTP wrapper with X-Correlation-ID & timing
│   ├── client/logger.ts                 # Masks JWTs, passwords & account numbers in reports
│   ├── config/env.ts                    # Zod env config + prod-readonly write guardrail
│   ├── db/ledgerDbClient.ts             # Direct SQLite reader for ledger assertions
│   └── schemas/                         # Zod schemas (auth, ledger, errors)
├── tests/
│   ├── fixtures.ts                      # Pre-authenticated account client fixtures
│   ├── functional/
│   ├── contract/
│   ├── security/
│   └── advanced/
└── performance/k6/
    ├── config/thresholds.js             # Shared SLA gates + HTML summary generator
    ├── smoke.js
    ├── load.js
    └── spike.js
```

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Run all API test suites

Playwright automatically starts `mock-api` on `http://127.0.0.1:4100`:

```bash
npm run typecheck
npm test
```

Run a single layer if needed:

```bash
npm run test:functional
npm run test:contract
npm run test:security
npm run test:advanced
```

View the Playwright HTML report (includes masked request/response logs per call):

```bash
npm run report
```

### 3. Run k6 performance profiles

Install [Grafana k6](https://grafana.com/docs/k6/latest/set-up/install-k6/), then start the local API in terminal 1:

```bash
npm run api:start
```

Run any profile in terminal 2:

```bash
npm run k6:smoke
npm run k6:load
npm run k6:spike
```

`load.js` writes an HTML summary dashboard to `reports/k6-load-summary.html`.

### 4. Run with Docker Compose

```bash
docker compose up --build --abort-on-container-exit
```

## Production Safety Guardrail

`src/config/env.ts` validates configuration at startup. Setting `TEST_ENV=prod-readonly` blocks all `POST`, `PUT`, and `DELETE` calls inside `ApiClient` so write tests cannot run accidentally against production accounts.

---

© 2026 R. V. Kautkar. All rights reserved.
