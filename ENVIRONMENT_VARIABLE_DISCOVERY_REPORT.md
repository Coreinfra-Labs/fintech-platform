# Environment Variable Discovery Report

**Scope:** read-only investigation of the fintech-platform Nx monorepo. No application, Docker, Nx, CI, or deployment configuration was changed for this report.

## 1. Verified service inventory

`pnpm exec nx show projects` reports the following application projects. The workspace also contains `fintech-shared-libs` and `web-e2e`, which are not production services in the requested set.

| Requested service | Nx project name | Repository location | Runtime |
|---|---|---|---|
| API Gateway | `api-gateway` | [`services/api-gateway`](services/api-gateway) | Node.js / Express |
| DLQ Processor | `dlq-processor` | [`services/dlq-processor`](services/dlq-processor) | Node.js / Express + Kafka consumer |
| Fraud Service | `fraud-service` | [`services/fraud-service`](services/fraud-service) | Node.js / Express + PostgreSQL + Kafka |
| Ledger Service | `ledger-service` | [`services/ledger-service`](services/ledger-service) | Node.js / Express + PostgreSQL |
| NIBSS Mock | `mock-services/nibss-mock` | [`services/mock-services/nibss-mock`](services/mock-services/nibss-mock) | Node.js / Express mock |
| Notification Service | `notification-service` | [`services/notification-service`](services/notification-service) | Node.js / Express + Kafka |
| Payment Service | `payment-service` | [`services/payment-service`](services/payment-service) | Node.js / Express + PostgreSQL |
| Transaction Service | `transaction-service` | [`services/transaction-service`](services/transaction-service) | Node.js / Express + PostgreSQL + Kafka |
| User Service | `user-service` | [`services/user-service`](services/user-service) | Node.js / Express + PostgreSQL |
| Wallet Service | `wallet-service` | [`services/wallet-service`](services/wallet-service) | Node.js / Express + PostgreSQL |
| Web Application | `web` | [`services/web`](services/web) | React + Vite, served by Nginx |

The Nx project name for NIBSS Mock is `mock-services/nibss-mock`; the release pipeline may refer to this service using a different release-facing name. This report uses the actual Nx project name and directory.

## 2. Discovery method and counts

Searched application and shared-library source for `process.env`, `import.meta.env`, destructured/computed environment access, `dotenv`, and configuration usage; traced imports from service entry points; compared results with root environment templates, Docker Compose, Dockerfiles, Nx project files, and deployment workflows.

- **35 distinct environment names** appear in service/shared-library application source, including `npm_package_version`.
- **34 are uppercase application/configuration names.**
- There is no application-wide environment validation schema. Joi usage found is for HTTP request and Kafka message payloads, not process configuration.
- No dynamic `process.env[...]`, environment destructuring, or alternate configuration-provider lookups were found in service/shared-library source.
- Node services initialize shared OpenTelemetry through their `src/otel.js` wrappers. Shared logger/telemetry configuration therefore applies even where a service does not directly reference those variables.
- The source uses `dotenv` in the Node service entry points other than DLQ Processor. Kubernetes supplies process environment directly and does not depend on dotenv.

“Required” below means required for a stated behavior or dependency, not necessarily checked by startup validation. The code generally does not validate presence or format centrally.

## 3. Shared Node.js service configuration

These variables are read indirectly by each of the ten Node.js services through its `src/otel.js` wrapper and `fintech-shared-libs`. Unless stated otherwise, they are optional because a fallback exists.

| Variable | Services | Purpose / consumer | Missing behavior and default | Production classification |
|---|---|---|---|---|
| `OTEL_SERVICE_NAME` | All ten Node services | OpenTelemetry resource service name; [`telemetry.js:9`](libs/shared-libs/utils/telemetry.js#L9). Each service wrapper supplies its own service-name fallback. | Uses the wrapper-provided service name. | Non-sensitive runtime; ConfigMap if overriding defaults. |
| `OTEL_SERVICE_VERSION` | All ten Node services | Telemetry and log resource version; [`telemetry.js:14`](libs/shared-libs/utils/telemetry.js#L14), [`logger.js:22`](libs/shared-libs/utils/logger.js#L22). | Falls back to `npm_package_version`, then `1.0.0`. | Non-sensitive runtime; ConfigMap. |
| `npm_package_version` | All ten Node services, fallback only | Version fallback in shared telemetry/logger; same locations as above. | Often injected by npm lifecycle commands, but direct `node` container commands do not guarantee it; then `1.0.0`. | Runtime/process-manager supplied; do not treat as an application secret or required Kubernetes setting. |
| `DEPLOYMENT_ENVIRONMENT` | All ten Node services | OpenTelemetry/log environment attribute; [`telemetry.js:15`](libs/shared-libs/utils/telemetry.js#L15), [`logger.js:23`](libs/shared-libs/utils/logger.js#L23). | Falls back to `NODE_ENV`, then `development`. | Non-sensitive runtime; ConfigMap. |
| `NODE_ENV` | All ten Node services through shared telemetry; some also use it directly | Telemetry environment and development-only error/database logging; [`telemetry.js:15`](libs/shared-libs/utils/telemetry.js#L15), [`logger.js:23`](libs/shared-libs/utils/logger.js#L23), and the individual error middleware/model files. | Dockerfiles set `production` for Node services; shared fallback is `development`. Not required to start, but the development fallback is inappropriate for production. | Non-sensitive runtime; Docker image currently sets it. |
| `OTEL_SERVICE_INSTANCE_ID` | All ten Node services | Telemetry/log instance identity; [`telemetry.js:16`](libs/shared-libs/utils/telemetry.js#L16), [`logger.js:24`](libs/shared-libs/utils/logger.js#L24). | Falls back to `HOSTNAME`, then `os.hostname()`. | Non-sensitive runtime; optional ConfigMap or Downward API. |
| `HOSTNAME` | All ten Node services through shared telemetry/logger | Host and instance identity; [`telemetry.js:16-17`](libs/shared-libs/utils/telemetry.js#L16), [`logger.js:24`](libs/shared-libs/utils/logger.js#L24). | Falls back to the OS hostname. Kubernetes normally supplies a pod hostname. | Platform-provided, non-sensitive; no Secret required. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | All ten Node services | OTLP trace exporter endpoint; [`telemetry.js:23`](libs/shared-libs/utils/telemetry.js#L23). | Uses `http://otel-collector:4317`. Exporting telemetry still requires a reachable collector for useful traces. | Infrastructure-provided, non-sensitive; ConfigMap. |
| `PROMETHEUS_METRICS_PORT` | All ten Node services | Port for shared Prometheus exporter; [`telemetry.js:33,36`](libs/shared-libs/utils/telemetry.js#L33). | Defaults to the `initTelemetry` call’s `metricsPort`, 9464. | Non-sensitive runtime/workload port; ConfigMap and container/service port mapping if scraped. |

Each service wrapper at `services/<service>/src/otel.js` calls `initTelemetry` with its service-specific default. `web` does not use this Node shared telemetry configuration.

## 4. Individual service configuration

The tables show service-specific variables. Every Node service additionally consumes the shared variables in Section 3. Defaults below are the defaults in source or the image unless noted otherwise.

### API Gateway

Entrypoint: [`services/api-gateway/src/index.js`](services/api-gateway/src/index.js). It imports `authMiddleware` and `rateLimitMiddleware` from `fintech-shared-libs`.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listen port | Optional; startup | Runtime | No | `3000` in application; Docker Compose also sets 3000. | [`src/index.js:86`](services/api-gateway/src/index.js#L86) |
| `USER_SERVICE_URL` | Proxies auth and profile routes to User Service | Needed for those features; startup does not check it | Runtime | No | `http://localhost:3001`; incorrect for Kubernetes unless explicitly routed. | [`src/index.js:24,35`](services/api-gateway/src/index.js#L24) |
| `WALLET_SERVICE_URL` | Wallet route proxy | Needed for wallet routes | Runtime | No | `http://localhost:3002`. | [`src/index.js:43`](services/api-gateway/src/index.js#L43) |
| `TRANSACTION_SERVICE_URL` | Transaction route proxy | Needed for transaction routes | Runtime | No | `http://localhost:3003`. | [`src/index.js:51`](services/api-gateway/src/index.js#L51) |
| `PAYMENT_SERVICE_URL` | Payment route proxy | Needed for payment routes | Runtime | No | `http://localhost:3004`. | [`src/index.js:59`](services/api-gateway/src/index.js#L59) |
| `FRAUD_SERVICE_URL` | Fraud route proxy | Needed for fraud routes | Runtime | No | `http://localhost:3005`. | [`src/index.js:67`](services/api-gateway/src/index.js#L67) |
| `NOTIFICATION_SERVICE_URL` | Notification route proxy | Needed for notification routes | Runtime | No | `http://localhost:3006`. | [`src/index.js:75`](services/api-gateway/src/index.js#L75) |
| `JWT_SECRET` | Verifies bearer JWTs for protected routes | Required for correct authentication, not process startup | Runtime | Yes | Shared auth fallback is a hardcoded development-style secret; using it is unsafe and must match User Service signing configuration. | [`middleware/auth.js:16`](libs/shared-libs/middleware/auth.js#L16) |
| `RATE_LIMIT` | In-memory API request limit per IP | Optional; feature tuning | Runtime | No | Defaults to `100` requests/minute. Each process/pod has local counters. | [`middleware/rateLimit.js:6`](libs/shared-libs/middleware/rateLimit.js#L6) |

`LEDGER_SERVICE_URL` appears in the root environment examples and is supplied to the API Gateway in Compose, but the gateway source has no ledger proxy and does not read it.

### DLQ Processor

Entrypoint: [`services/dlq-processor/src/index.js`](services/dlq-processor/src/index.js). It initializes Kafka before opening its HTTP listener.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | Health HTTP listener | Optional; listener starts after Kafka connection | Runtime | No | `3009`; Dockerfile sets `3009`. | [`src/index.js:8`](services/dlq-processor/src/index.js#L8) |
| `KAFKA_BROKERS` | Kafka producer/consumer bootstrap addresses through shared `KafkaService` | Required for DLQ processing and successful service startup | Runtime | Not inherently; credentials could be included in broker configuration but this code has no separate auth variables | Defaults to `localhost:9092`; connection failure is caught by startup and exits the process. | [`libs/shared-libs/services/kafka.js:13`](libs/shared-libs/services/kafka.js#L13) |

The DLQ entry point does not call `dotenv.config()`; local `.env` files are not loaded by that process. Container/Kubernetes environment injection works normally.

### Fraud Service

Entrypoint: [`services/fraud-service/src/index.js`](services/fraud-service/src/index.js). Startup authenticates PostgreSQL, syncs models, connects Kafka, then starts its HTTP listener.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener | Optional; startup | Runtime | No | `3005`; Dockerfile sets `3005`. | [`src/index.js:23`](services/fraud-service/src/index.js#L23) |
| `DATABASE_URL` | PostgreSQL fraud schema | Required for database-backed startup and operation | Runtime | Yes (contains credentials) | Falls back to a hardcoded localhost URL with development credentials; startup authentication failure exits. | [`src/models/index.js:5`](services/fraud-service/src/models/index.js#L5) |
| `KAFKA_BROKERS` | Fraud consumer and event producer | Required for Kafka-dependent startup/operation | Runtime | Not inherently | Shared helper defaults to `localhost:9092`; connection failure exits. | [`src/index.js:5,36`](services/fraud-service/src/index.js#L5), [`libs/shared-libs/services/kafka.js:13`](libs/shared-libs/services/kafka.js#L13) |
| `FRAUD_THRESHOLD` | Amount threshold in fraud route and consumer | Optional; fraud-rule behavior | Runtime | No | Defaults to `500000`. | [`src/routes/fraud.js:9`](services/fraud-service/src/routes/fraud.js#L9), [`src/consumers/fraudConsumer.js:9`](services/fraud-service/src/consumers/fraudConsumer.js#L9) |
| `HIGH_RISK_THRESHOLD` | High-risk score threshold | Optional; fraud-rule behavior | Runtime | No | Defaults to `50`. | [`src/consumers/fraudConsumer.js:12`](services/fraud-service/src/consumers/fraudConsumer.js#L12) |

`MAX_RETRIES` is in the root example and Compose fraud environment, but fraud-service source does not read it.

### Ledger Service

Entrypoint: [`services/ledger-service/src/index.js`](services/ledger-service/src/index.js). Startup authenticates PostgreSQL and syncs models before listening.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener | Optional; startup | Runtime | No | `3008`; Dockerfile sets `3008`. | [`src/index.js:22`](services/ledger-service/src/index.js#L22) |
| `DATABASE_URL` | PostgreSQL ledger schema | Required for startup and ledger operations | Runtime | Yes (contains credentials) | Model uses hardcoded localhost development URL if absent; startup DB error exits. | [`src/models/index.js:5`](services/ledger-service/src/models/index.js#L5) |
| `WALLET_SERVICE_URL` | Ledger route calls Wallet Service | Needed for routes that query wallet data; not startup-validated | Runtime | No | `http://localhost:3002`. | [`src/routes/ledger.js:11`](services/ledger-service/src/routes/ledger.js#L11) |

### NIBSS Mock

Entrypoint: [`services/mock-services/nibss-mock/src/index.js`](services/mock-services/nibss-mock/src/index.js). It is a mock provider, not evidence of a real production payment-provider integration.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener for mock endpoints | Optional; startup | Runtime | No | `3007`; Dockerfile sets `3007`. | [`src/index.js:22`](services/mock-services/nibss-mock/src/index.js#L22) |

No database, Kafka, Redis, or provider credentials are read by this mock service.

### Notification Service

Entrypoint: [`services/notification-service/src/index.js`](services/notification-service/src/index.js). It imports `src/routes/notification.js` at module load and connects Kafka before opening HTTP.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener | Optional; startup after Kafka | Runtime | No | `3006`; Dockerfile sets `3006`. | [`src/index.js:22`](services/notification-service/src/index.js#L22) |
| `KAFKA_BROKERS` | Notification Kafka consumer | Required for service startup and event handling | Runtime | Not inherently | Shared helper defaults to `localhost:9092`; connection failure exits startup. | [`src/index.js:5,30`](services/notification-service/src/index.js#L5), [`libs/shared-libs/services/kafka.js:13`](libs/shared-libs/services/kafka.js#L13) |
| `EMAIL_USER` | Gmail transport account/sender | Feature configuration for email | Runtime | Usually no; account identity | Defaults to `noreply@fintech.com`, a placeholder that is not proven valid. | [`src/routes/notification.js:13,146`](services/notification-service/src/routes/notification.js#L13) |
| `EMAIL_PASSWORD` | Gmail SMTP credential | Required for functional email delivery | Runtime | Yes | Defaults to `your-app-password`, a placeholder; missing/invalid credential fails when sending. | [`src/routes/notification.js:14`](services/notification-service/src/routes/notification.js#L14) |
| `TWILIO_ACCOUNT_SID` | Twilio client account identifier | Currently required at module load due to the client constructor; also SMS feature | Runtime | Treat as sensitive account identifier | No default. Missing credentials cause `twilio(undefined, undefined)` to throw during route module loading. | [`src/routes/notification.js:20-22`](services/notification-service/src/routes/notification.js#L20) |
| `TWILIO_AUTH_TOKEN` | Twilio API authentication | Currently required at module load and for SMS | Runtime | Yes | No default; missing token participates in startup constructor failure above. | [`src/routes/notification.js:20-22`](services/notification-service/src/routes/notification.js#L20) |
| `TWILIO_PHONE` | SMS sender number | Required for successful SMS sends | Runtime | No (provider sender identity) | No default; missing value causes SMS requests to fail. | [`src/routes/notification.js:62`](services/notification-service/src/routes/notification.js#L62) |
| `USER_SERVICE_URL` | Retrieves user contact information | Required for contact lookup feature | Runtime | No | `http://localhost:3001`; failures are logged and converted to null contact values. | [`src/services/userWalletService.js:8`](services/notification-service/src/services/userWalletService.js#L8) |
| `WALLET_SERVICE_URL` | Resolves wallet ID to user ID | Required for wallet-based contact lookup | Runtime | No | `http://localhost:3002`; lookup failures return null. | [`src/services/userWalletService.js:7`](services/notification-service/src/services/userWalletService.js#L7) |
| `JWT_SECRET` | Signs short-lived tokens for User Service profile lookups | Required for successful authenticated contact lookup; not startup | Runtime | Yes | Defaults to a different development secret from gateway’s fallback; must match User Service’s JWT verifier for this integration. | [`src/services/userWalletService.js:9`](services/notification-service/src/services/userWalletService.js#L9) |

There is a second `src/services/kafka.js` that also reads `KAFKA_BROKERS`, but the service entry point imports `KafkaService` from `fintech-shared-libs`; the local helper is not imported by the active entry point. `MAX_RETRIES` supplied in Compose is not read by notification-service source.

### Payment Service

Entrypoint: [`services/payment-service/src/index.js`](services/payment-service/src/index.js). It imports its Sequelize model before starting the HTTP server; its database connection failure is logged and the process continues listening.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener | Optional; startup | Runtime | No | `3004`; Dockerfile sets `3004`. | [`src/index.js:22`](services/payment-service/src/index.js#L22) |
| `DATABASE_URL` | PostgreSQL payment schema | Required to construct the Sequelize connection and for payment persistence | Runtime | Yes (contains credentials) | No fallback. Verified Sequelize constructor throws when passed an undefined URL; if configured but DB is unreachable, app logs and continues without database functionality. | [`src/models/index.js:3`](services/payment-service/src/models/index.js#L3), [`src/index.js:29-41`](services/payment-service/src/index.js#L29) |
| `NIBSS_API_URL` | Account validation provider endpoint | Required for account-validation feature to use the intended production provider | Runtime | No (endpoint) | Defaults to `http://nibss-mock:3007`; unsuitable as a real provider unless deliberately used. | [`src/routes/payment.js:127`](services/payment-service/src/routes/payment.js#L127) |

The payment route has Kafka event publishing code, but `payment-service/src/index.js` does not construct or inject a Kafka service. Therefore `KAFKA_BROKERS` is **not currently read by the active payment service path**, and setting it alone does not activate event publishing.

### Transaction Service

Entrypoint: [`services/transaction-service/src/index.js`](services/transaction-service/src/index.js). Startup authenticates PostgreSQL, connects Kafka, starts the HTTP listener and consumer; exceptions during initialization exit.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener | Optional; startup | Runtime | No | `3003`; Dockerfile sets `3003`. | [`src/index.js:23`](services/transaction-service/src/index.js#L23) |
| `DATABASE_URL` | PostgreSQL transaction, outbox, inbox and DLQ models | Required for startup and persistence | Runtime | Yes (contains credentials) | Falls back to hardcoded localhost development credentials; failed startup authentication exits. | [`src/models/index.js:8`](services/transaction-service/src/models/index.js#L8) |
| `KAFKA_BROKERS` | Transaction producer and consumer | Required for event-driven startup/operation | Runtime | Not inherently | Shared Kafka helper defaults to `localhost:9092`; failed connection exits. | [`src/index.js:5,36`](services/transaction-service/src/index.js#L5), [`libs/shared-libs/services/kafka.js:13`](libs/shared-libs/services/kafka.js#L13) |
| `LEDGER_SERVICE_URL` | Transaction consumer calls Ledger Service | Required for ledger-recording behavior, but not startup | Runtime | No | Consumer defaults to `null` and skips the ledger HTTP request. | [`src/consumers/transactionConsumer.js:29`](services/transaction-service/src/consumers/transactionConsumer.js#L29) |
| `MAX_RETRIES` | Transaction consumer retry policy | Optional; processing behavior | Runtime | No | Defaults to `3`. | [`src/consumers/transactionConsumer.js:8`](services/transaction-service/src/consumers/transactionConsumer.js#L8) |

### User Service

Entrypoint: [`services/user-service/src/index.js`](services/user-service/src/index.js). Startup authenticates PostgreSQL and syncs models before listening.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener | Optional; startup | Runtime | No | `3001`; Dockerfile sets `3001`. | [`src/index.js:31`](services/user-service/src/index.js#L31) |
| `DATABASE_URL` | PostgreSQL users and sessions | Required for startup and user operations | Runtime | Yes (contains credentials) | Falls back to hardcoded localhost development credentials; database startup failure exits. | [`src/models/index.js:5`](services/user-service/src/models/index.js#L5) |
| `JWT_SECRET` | Signs and verifies user JWTs | Required for registration/login and authenticated profile routes; not validated at startup | Runtime | Yes | No default in User Service. Missing signing key causes token operations to fail. Must match gateway and Notification Service verifier/signer where those integrations are used. | [`src/routes/auth.js:46-47,88-89,115`](services/user-service/src/routes/auth.js#L46), [`src/middleware/auth.js:16`](services/user-service/src/middleware/auth.js#L16) |
| `JWT_EXPIRE` | JWT token expiration | Optional; token behavior | Runtime | No | Defaults to `7d`. | [`src/routes/auth.js:47`](services/user-service/src/routes/auth.js#L47) |
| `REDIS_URL` | Listed in Compose and root examples, but no source read | Not required by current implementation | Runtime declaration only | May contain credentials if used elsewhere | No application default/consumer. | Compose [`docker-compose.yaml:121`](docker-compose.yaml#L121); no service source reference |

### Wallet Service

Entrypoint: [`services/wallet-service/src/index.js`](services/wallet-service/src/index.js). Startup authenticates PostgreSQL and syncs models before listening.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listener | Optional; startup | Runtime | No | `3002`; Dockerfile sets `3002`. | [`src/index.js:22`](services/wallet-service/src/index.js#L22) |
| `DATABASE_URL` | PostgreSQL wallet data | Required for startup and wallet operations | Runtime | Yes (contains credentials) | Falls back to hardcoded localhost development credentials; DB connection failure exits. | [`src/models/index.js:5`](services/wallet-service/src/models/index.js#L5) |

Wallet Service does not read `REDIS_URL`. Redis is present in Compose but does not appear to be a runtime application dependency in the inspected source.

### Web Application

Build configuration: [`services/web/Dockerfile`](services/web/Dockerfile), [`services/web/src/services/api.js`](services/web/src/services/api.js), and [`services/web/src/otel.js`](services/web/src/otel.js). The final image runs Nginx and does not execute Node application code at container startup.

| Variable | Purpose | Required / startup or feature | Build/runtime | Secret? | Default / missing behavior | Source |
|---|---|---|---|---|---|---|
| `VITE_API_URL` | Browser API base URL | Required for correct production API routing; not required for bundle build | **Build-time** | No; public client setting | Source defaults to `http://localhost:3000/api`; Dockerfile ARG has the same default. Runtime Kubernetes env injection will not rewrite the built bundle. | [`src/services/api.js:4`](services/web/src/services/api.js#L4), [`Dockerfile:9-10`](services/web/Dockerfile#L9) |
| `REACT_APP_SERVICE_NAME` | Browser telemetry service name | Optional telemetry value | Intended build-time; currently not exposed as Vite env | No | Source fallback is `web`. Vite-generated bundle retains an empty-object property lookup, so a `REACT_APP_*` build variable is not wired into the browser bundle by the current Vite configuration. | [`src/otel.js:9`](services/web/src/otel.js#L9) |
| `REACT_APP_SERVICE_VERSION` | Browser telemetry version | Optional telemetry value | Intended build-time; currently not exposed as Vite env | No | Fallback `1.0.0`; same Vite exposure limitation. | [`src/otel.js:15`](services/web/src/otel.js#L15) |
| `REACT_APP_OTEL_ENDPOINT` | Browser trace exporter endpoint | Optional telemetry value | Intended build-time; currently not exposed as Vite env | No | Falls back to `${window.location.origin}/otel/v1/traces`; same Vite exposure limitation. | [`src/otel.js:22`](services/web/src/otel.js#L22) |
| `NODE_ENV` | Telemetry deployment environment | Optional | Build-time | No | Vite build substitutes `production`; source fallback is `development`. | [`src/otel.js:16`](services/web/src/otel.js#L16) |

The existing Compose file passes `VITE_API_URL` as a Docker build argument. The web Dockerfile applies it before `vite build`, which is the appropriate phase for this variable. No secrets belong in Vite variables because browser bundle values are public.

## 5. Shared variables and value relationships

| Variable | Consumers | Value relationship | Production management |
|---|---|---|---|
| `DATABASE_URL` | User, Wallet, Ledger, Transaction, Fraud, Payment | Each service must be configured for its intended database/schema. The repo examples use the same PostgreSQL database string; whether databases are isolated operationally is not established by this repo. | Store credential-bearing URLs in Secrets/External Secrets. Prefer separate least-privilege DB identities per service; this is a production design recommendation, not current enforced code behavior. |
| `JWT_SECRET` | User, API Gateway, Notification Service | Must be the same signing/verifying secret for the current JWT architecture: User signs, Gateway verifies, Notification signs short-lived lookup token. | Centrally manage a shared secret, but project it only into these three workloads. |
| `KAFKA_BROKERS` | Transaction, Fraud, Notification, DLQ Processor; dormant notification helper | Same broker cluster/bootstrap addresses if they share the same Kafka deployment. No separate username/password variables are read by current Kafka helper. | ConfigMap for endpoint(s); use External Secrets only if future authenticated Kafka config requires credentials. |
| `PORT` | All ten Node services | Service-specific ports and defaults; do not assume one common port. | Image/workload configuration; ConfigMap only if overriding. |
| `NODE_ENV` | All Node services; Web build | Backend Dockerfiles set `production`; web build substitutes production. | Runtime image value for Node; build environment for web. |
| Telemetry variables in Section 3 | All ten Node services | Service-specific name/instance; endpoint and environment are typically shared values. | ConfigMap/Downward API; no secret. |
| `USER_SERVICE_URL` | API Gateway, Notification | Both should resolve to the cluster User Service for their respective calls. | ConfigMap. |
| `WALLET_SERVICE_URL` | API Gateway, Ledger, Notification | Same Wallet Service address may be used for all current consumers. | ConfigMap. |
| `LEDGER_SERVICE_URL` | Transaction Service | Transaction-to-ledger endpoint. Not used by API Gateway despite appearing in a generic env template and Compose gateway environment. | ConfigMap. |
| `VITE_API_URL` | Web build | Environment-specific public URL; compile-time, not runtime. | Build argument/build environment, not Kubernetes runtime Secret or ConfigMap. |

There is no source evidence that Redis is shared by any service. It is not included in this shared runtime set.

## 6. Missing and inconsistent configuration

### Source variables not completely represented by current examples

- `JWT_EXPIRE`, `RATE_LIMIT`, `OTEL_SERVICE_VERSION`, `DEPLOYMENT_ENVIRONMENT`, `OTEL_SERVICE_INSTANCE_ID`, and `npm_package_version` are not meaningfully documented as service configuration in the root templates.
- `VITE_API_URL` appears as a Compose build argument/default but is not a plain variable in `.env.example`.
- The `.env.example` contains a pasted YAML-like transaction environment fragment (`OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_PROTOCOL`, `PROMETHEUS_METRICS_PORT`, `LOGS_JSON`) rather than a valid dotenv block. Of these, source consumes the first, second, and metrics port; it does not consume `OTEL_EXPORTER_OTLP_PROTOCOL` or `LOGS_JSON`.
- `HOSTNAME` is not a user-configured template requirement; Kubernetes supplies it by default. `npm_package_version` is normally a tool-injected variable, but direct Docker `node` execution may not supply it.

### Variables configured but not consumed by the indicated service

- `REDIS_URL`: root examples and Compose User Service environment; no application source reads it. Redis is started by Compose but the application does not use it.
- `LEDGER_SERVICE_URL`: Compose sets it on API Gateway and root `.env.example` lists it among gateway endpoints; API Gateway has no ledger proxy. Transaction Service does consume this variable.
- `MAX_RETRIES`: Compose supplies it to Fraud and Notification, but those services do not read it. Transaction Service is the actual code consumer.
- `OTEL_EXPORTER_OTLP_PROTOCOL`, `LOGS_JSON`: shown in `.env.example` fragment, not consumed by application source.
- Payment event publishing: a Kafka service is conditionally used by the payment route, but the active payment entrypoint never initializes/injects it. `KAFKA_BROKERS` cannot enable this behavior as currently wired.
- `REACT_APP_*`: the Web source accesses these names, but Vite does not expose them by default. The generated bundle checked in this workspace still had `{}.REACT_APP_*` lookups; those fall through to source defaults, so external build values are currently ineffective.

### Deployment configuration limits

- No Kubernetes manifests, Helm charts, or Terraform configuration were found in this repository.
- Deployment workflows configure AWS/GitOps/Argo CD and promote an image; the Dev workflow updates an image with `kubectl set image`. The inspected workflows do not define the application environment variables in container specs.
- Staging and Production update an external GitOps repository referenced by workflow variables. That repository was not available for this audit, so its ConfigMaps, Secrets, ExternalSecrets, probes and service URLs cannot be verified.
- No `.env` file was present. The only root templates found were `.env.example` and `.env.examplenew`.

## 7. Production classification

### A. Non-sensitive application configuration

`PORT`, `USER_SERVICE_URL`, `WALLET_SERVICE_URL`, `TRANSACTION_SERVICE_URL`, `PAYMENT_SERVICE_URL`, `FRAUD_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `LEDGER_SERVICE_URL`, `KAFKA_BROKERS` (addresses only), `NIBSS_API_URL`, `FRAUD_THRESHOLD`, `HIGH_RISK_THRESHOLD`, `MAX_RETRIES`, `JWT_EXPIRE`, `RATE_LIMIT`, `NODE_ENV`, `DEPLOYMENT_ENVIRONMENT`, `OTEL_SERVICE_NAME`, `OTEL_SERVICE_VERSION`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `PROMETHEUS_METRICS_PORT`, and Web `VITE_API_URL` are non-secret configuration.

### B. Sensitive configuration

- `DATABASE_URL` contains database credentials in current examples and should be treated as secret in full.
- `JWT_SECRET` is a signing key and must be a Kubernetes Secret/ExternalSecret value.
- `EMAIL_PASSWORD` and `TWILIO_AUTH_TOKEN` are secrets.
- `TWILIO_ACCOUNT_SID` is an account identifier; treat as sensitive operational configuration and store with Twilio credentials.

No AWS SDK, IAM role, S3, SQS/SNS, Secrets Manager, Parameter Store, KMS, or Pod Identity access was found in the service application code inspected. The CI/CD deployment workflows use AWS OIDC roles, which are deployment credentials, not application variables. Do not assign an application IRSA/Pod Identity role based solely on these findings.

### C. Infrastructure-provided configuration

Database connection URL, Kafka broker endpoint(s), internal Kubernetes service URLs, NIBSS endpoint, OTLP collector endpoint, and `HOSTNAME` are infrastructure/environment specific. The repo does not establish production endpoint values.

### D. Build-time configuration

- `VITE_API_URL` is compiled into Web assets and must be passed to the Docker build.
- Web `REACT_APP_*` references are not currently correctly connected to Vite build variables.
- Other Node service environment settings are runtime values; no service Dockerfile declares application-specific build `ARG`s.

### E. Runtime configuration

All Node service settings in Sections 3 and 4 are read at runtime. Web is static Nginx output; Kubernetes runtime environment injection cannot change its already-built API endpoint or telemetry bundle configuration.

## 8. Startup and operational requirements

| Service | Minimum configuration for process start | Dependencies for normal operation | Health endpoint evidence |
|---|---|---|---|
| API Gateway | `PORT` is optional; process listens on default 3000. JWT secret is not startup-validated. | Correct service URLs for proxying; a JWT secret matching User Service for authenticated routes; `RATE_LIMIT` optional. | `/health` is static success and does not check downstream services. |
| DLQ Processor | Valid/reachable `KAFKA_BROKERS`; default is localhost and connection failure exits. Listener starts after Kafka. | Kafka DLQ topics and consumer permissions/availability. | `/health` is static after Kafka startup; no Kafka readiness refresh. |
| Fraud Service | Reachable PostgreSQL and Kafka; failure during startup exits. `DATABASE_URL` and `KAFKA_BROKERS` have unsafe localhost fallbacks. | Fraud rules, event topics and database. | `/health` returns static success; no ongoing dependency check. |
| Ledger Service | Reachable PostgreSQL; failure exits. `DATABASE_URL` has unsafe localhost fallback. | `WALLET_SERVICE_URL` for wallet-dependent routes. | `/health` returns static success. |
| NIBSS Mock | No required external env; `PORT` defaults to 3007. | None for its mock role. It is not a real provider. | `/health` returns static success. |
| Notification Service | Reachable Kafka; failure exits. Twilio SID and auth token are also currently required at module load because the route constructs the Twilio client before startup. | SMTP credentials for email; Twilio values for SMS; JWT secret + User/Wallet URLs for wallet-to-contact notifications. | `/health` is static after Kafka connection, not a check of email/SMS providers. |
| Payment Service | `DATABASE_URL` is required at Sequelize model construction; missing value throws before listener startup. | Reachable DB for persistence; production `NIBSS_API_URL` for the intended provider. Kafka event publishing is not wired into active startup. | `/health` is static. DB auth failure after listener opens is logged but does not terminate the process. |
| Transaction Service | Reachable PostgreSQL and Kafka; failures exit. Defaults point to localhost. | `LEDGER_SERVICE_URL` for ledger recording; without it consumer skips the call. Kafka topics and DB availability. | `/health` is static; no ongoing dependency check. |
| User Service | Reachable PostgreSQL; failure exits. `DATABASE_URL` falls back to localhost development credentials. | `JWT_SECRET` for signing/verifying auth tokens; optional `JWT_EXPIRE`. | `/health` is static. |
| Wallet Service | Reachable PostgreSQL; failure exits. `DATABASE_URL` falls back to localhost development credentials. | Wallet database; there is no Redis code dependency. | `/health` is static. |
| Web | Nginx serves generated static output; no application runtime env is required at container start. | Build image with correct `VITE_API_URL`; browser must reach that API endpoint. | Compose checks `/`; no Kubernetes probe is present in this repository. |

All Node backend services expose a `/health` route returning an `ok` response. This confirms process-level HTTP response only, not readiness of databases, Kafka, or external providers.

## 9. Future Kubernetes configuration mapping

This is a discovery mapping only; no Kubernetes resources were created.

| Future source | Variables/settings |
|---|---|
| ConfigMap | Non-secret service URLs, Kafka broker addresses, `PORT` overrides, `NODE_ENV`, `DEPLOYMENT_ENVIRONMENT`, `JWT_EXPIRE`, `MAX_RETRIES`, fraud thresholds, `RATE_LIMIT`, OTLP endpoint, telemetry service/version names, metrics port, email sender identity and Twilio sender phone. |
| Kubernetes Secret / External Secrets | Full credential-bearing `DATABASE_URL`; `JWT_SECRET`; `EMAIL_PASSWORD`; `TWILIO_AUTH_TOKEN`; preferably `TWILIO_ACCOUNT_SID` grouped with provider credentials. Keep secrets scoped to only consuming workloads. |
| Workload identity / IAM role | No direct application evidence supports assigning an application AWS role. Reassess only if the external database/Kafka/secrets integration requires AWS API access. Deployment workflows’ AWS OIDC role is separate. |
| Downward API / platform-provided | `HOSTNAME`/pod name and other pod identity values if needed. |
| Image build configuration | Web `VITE_API_URL`. `REACT_APP_*` should not be relied on in this Vite application as currently implemented. |
| Kubernetes-native workload settings | Replicas, ports, CPU/memory, liveness/readiness/startup probes, service account, security context, PDB/HPA, network policy and termination grace period; these are not application environment variables. |
| Other infrastructure-managed | PostgreSQL, Kafka, cluster DNS/Services, OTLP collector, and any real NIBSS provider endpoint. |

Do not inject `REDIS_URL` unless the application starts consuming Redis. Avoid treating service-specific database credentials as one shared credential simply because current examples use one PostgreSQL URL.

## 10. Risks and recommendations (no implementation performed)

1. **High — Notification Service startup is coupled to Twilio credentials.** Twilio client construction occurs during route module import; a local check with missing credentials throws `username is required`. This prevents service startup even if only Kafka/email notification is intended.
2. **High — Unsafe database fallback credentials.** User, Wallet, Ledger, Transaction and Fraud model modules contain a development PostgreSQL URL. Production must always override it; current code does not reject the unsafe fallback.
3. **High — Payment database URL has no fallback.** Sequelize throws when `DATABASE_URL` is undefined. With an unreachable but syntactically valid URL, Payment Service logs failure and continues serving while its persistence feature is unavailable.
4. **High — JWT fallback mismatch and secret exposure risk.** Gateway and Notification have hardcoded defaults while User has no default. Correct cross-service JWT behavior requires an explicitly supplied common secret; defaults are unsafe and inconsistent.
5. **High — Payment Kafka publishing is not activated.** The active entrypoint never injects a Kafka service into payment routes; environment configuration alone cannot enable the intended event path.
6. **High — Frontend API URL is build-time.** A production image built with the fallback points the browser to `localhost:3000`, which is the browser user's machine, not the cluster.
7. **Medium — `REACT_APP_*` is a Create React App naming convention, not Vite configuration.** The generated bundle uses empty-object property fallbacks; provided build values do not take effect.
8. **Medium — Kafka fallback is localhost.** Kafka consumers/producers that omit `KAFKA_BROKERS` attempt localhost and may fail startup. There is no separate Kafka security configuration in the source.
9. **Medium — Static health routes overstate readiness.** They can return success when a service's dependency later becomes unavailable; no readiness checks exist in the repository.
10. **Medium — Notification integrations fail softly in some paths.** Email uses placeholder fallback credentials; contact lookup errors become null contacts. Successful process start does not imply actual delivery.
11. **Medium — Redis and several config declarations are stale/unconsumed.** Compose starts Redis and sets `REDIS_URL` for User Service, but application code does not use it. Similar mismatch applies to gateway `LEDGER_SERVICE_URL`, Fraud/Notification `MAX_RETRIES`, `LOGS_JSON`, and `OTEL_EXPORTER_OTLP_PROTOCOL`.
12. **Unverified — Kubernetes/GitOps environment.** The external GitOps repository and production infrastructure are not in this checkout, so actual environment values, Secrets, ConfigMaps, pod probes/resources, IAM bindings, database isolation and network policy remain unknown.

## 11. Investigation coverage and limitations

### Inspected

- Nx project inventory and each of the 11 service `project.json` configurations.
- Service application source, entry points, model configuration, middleware, consumers, routes and per-service telemetry wrappers.
- `libs/shared-libs` exports, telemetry/logger, authentication, rate limiting, and Kafka service implementation.
- Root `.env.example` and `.env.examplenew`; verified there is no root `.env` and no per-service `.env` template.
- `docker-compose.yaml`, all 11 service Dockerfiles, web Vite config/package scripts, and Nx build/test targets.
- GitHub Actions deployment workflow declarations relevant to environment injection and image promotion.
- Repository search for Kubernetes, Helm and Terraform configuration; none were found in this checkout.

### Not verified

- External GitOps repository values/manifests, Terraform-managed resources, live GitHub Environment variables/secrets, deployed AWS/EKS resources, production databases, broker security settings, or provider credentials.
- Real network connectivity or live service behavior in production.
- Exact database/schema authorization boundaries outside the checked-in model/schema code.
- Whether a production runtime injects additional variables not represented in this repository.

No real secret values were generated or exposed. The values in checked-in example files are placeholders/development examples, not verified production credentials.

## Final answer

The 11 services have identifiable source-level configuration requirements, but the repository alone does **not** establish that all can run reliably in production. Several services can start without every feature being operational, and some dependencies have unsafe defaults. In addition, Notification startup currently requires Twilio credentials at import time, Payment requires `DATABASE_URL` during model construction, Payment event publishing is unwired, Web API routing must be set at image build time, and external Kubernetes/GitOps configuration is unavailable for inspection. Production readiness therefore requires both correct external configuration and resolution/acceptance of those application-level gaps.
