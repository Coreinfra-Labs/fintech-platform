# Environment Variable Reference

This reference and the per-service `.env.example` files document source-backed configuration. They do not change loading behavior or guarantee successful startup. Do not commit populated `.env` files; use these files only as templates.

## A. Service inventory

The Nx workspace contains the following 11 application services. `fintech-shared-libs` and `web-e2e` are workspace projects, not services in this list.

| Service | Nx project | Template |
|---|---|---|
| API Gateway | `api-gateway` | [`services/api-gateway/.env.example`](services/api-gateway/.env.example) |
| DLQ Processor | `dlq-processor` | [`services/dlq-processor/.env.example`](services/dlq-processor/.env.example) |
| Fraud Service | `fraud-service` | [`services/fraud-service/.env.example`](services/fraud-service/.env.example) |
| Ledger Service | `ledger-service` | [`services/ledger-service/.env.example`](services/ledger-service/.env.example) |
| NIBSS Mock | `mock-services/nibss-mock` | [`services/mock-services/nibss-mock/.env.example`](services/mock-services/nibss-mock/.env.example) |
| Notification Service | `notification-service` | [`services/notification-service/.env.example`](services/notification-service/.env.example) |
| Payment Service | `payment-service` | [`services/payment-service/.env.example`](services/payment-service/.env.example) |
| Transaction Service | `transaction-service` | [`services/transaction-service/.env.example`](services/transaction-service/.env.example) |
| User Service | `user-service` | [`services/user-service/.env.example`](services/user-service/.env.example) |
| Wallet Service | `wallet-service` | [`services/wallet-service/.env.example`](services/wallet-service/.env.example) |
| Web Application | `web` | [`services/web/.env.example`](services/web/.env.example) |

## B. Individual configuration summary

All Node.js services also consume the shared telemetry/runtime settings in Section C. `NODE_ENV` is set by the Node Dockerfiles to `production`; examples use `development` for local use.

| Service | Service-specific variables | Startup / feature notes |
|---|---|---|
| API Gateway | `PORT`, `USER_SERVICE_URL`, `WALLET_SERVICE_URL`, `TRANSACTION_SERVICE_URL`, `PAYMENT_SERVICE_URL`, `FRAUD_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `JWT_SECRET`, `RATE_LIMIT` | Process starts with defaults. Correct URLs and matching `JWT_SECRET` are needed for routing/authentication. |
| DLQ Processor | `PORT`, `KAFKA_BROKERS` | Kafka connection is required before its HTTP listener starts. |
| Fraud Service | `PORT`, `DATABASE_URL`, `KAFKA_BROKERS`, `FRAUD_THRESHOLD`, `HIGH_RISK_THRESHOLD` | Database and Kafka startup connectivity required; thresholds have source defaults. |
| Ledger Service | `PORT`, `WALLET_SERVICE_URL` | Current startup fails before listening: `models/index.js` exports no `sequelize`, but `src/index.js` calls `sequelize.authenticate()`. No environment value can remedy this. |
| NIBSS Mock | `PORT` | No database, Kafka, Redis or external credential is read. It is a mock provider. |
| Notification Service | `PORT`, `KAFKA_BROKERS`, `JWT_SECRET`, `USER_SERVICE_URL`, `WALLET_SERVICE_URL`, `EMAIL_USER`, `EMAIL_PASSWORD`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE` | Kafka required for startup. Current Twilio client construction makes SID and token required at module load. Email/SMS values are needed for delivery features. |
| Payment Service | `PORT`, `DATABASE_URL`, `NIBSS_API_URL` | `DATABASE_URL` must be present at model construction. NIBSS URL defaults to the mock. Payment Kafka publishing is not wired to the active entrypoint. |
| Transaction Service | `PORT`, `DATABASE_URL`, `KAFKA_BROKERS`, `LEDGER_SERVICE_URL`, `MAX_RETRIES` | Database and Kafka required for startup; missing ledger URL skips ledger recording. |
| User Service | `PORT`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRE` | Database required for startup; JWT secret required for auth operations. |
| Wallet Service | `PORT`, `DATABASE_URL` | Database required for startup. Redis is not consumed by source. |
| Web Application | `VITE_API_URL` | Build-time public setting baked into Vite assets; runtime Kubernetes env injection cannot change it. |

Service-specific defaults and source locations are described in the discovery report. Optional fields are included where the application actually reads them; absence does not always prevent startup.

## C. Shared variables

These are read by all ten Node services through `src/otel.js` wrappers and shared-library telemetry/logger code. They are optional because shared code has defaults.

| Variable | Services | Behavior / sharing |
|---|---|---|
| `OTEL_SERVICE_NAME` | All ten Node services | Each wrapper has a service-specific fallback; do not set the same explicit service name for every service. |
| `OTEL_SERVICE_VERSION` | All ten Node services | Optional; falls back to `npm_package_version`, then `1.0.0`. |
| `npm_package_version` | All ten Node services, fallback | Usually process-manager supplied. Direct `node` entrypoints may not get it. |
| `DEPLOYMENT_ENVIRONMENT` | All ten Node services | Optional; falls back to `NODE_ENV`, then `development`. Same environment value is appropriate within one deployment environment. |
| `NODE_ENV` | All ten Node services | Image default is `production`; controls telemetry and some error/database logging. |
| `OTEL_SERVICE_INSTANCE_ID` | All ten Node services | Optional; falls back to `HOSTNAME`, then OS hostname. Should be unique per process if explicitly set. |
| `HOSTNAME` | All ten Node services | Runtime/platform supplied in container environments; no manual value normally needed. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | All ten Node services | Optional shared collector endpoint; defaults to `http://otel-collector:4317`. |
| `PROMETHEUS_METRICS_PORT` | All ten Node services | Optional; defaults to 9464 per pod/process. |

Other multi-service variables:

| Variable | Consumers | Value relationship |
|---|---|---|
| `DATABASE_URL` | User, Wallet, Transaction, Fraud, Payment | Each service should receive only its required database permissions. Current examples use one PostgreSQL URL; service-specific DB identities are not enforced by code. Ledger Service has a startup defect and does not read this variable. |
| `JWT_SECRET` | User, API Gateway, Notification | The same value is required by the existing sign/verify flows. Store centrally and inject only into these three services. |
| `KAFKA_BROKERS` | DLQ Processor, Fraud, Notification, Transaction | Same broker endpoints when sharing a Kafka cluster; the current helper defines no separate Kafka auth variables. |
| `USER_SERVICE_URL` | API Gateway, Notification | Both address User Service. |
| `WALLET_SERVICE_URL` | API Gateway, Ledger, Notification | All current consumers address Wallet Service. |
| `PORT` | All ten Node services | Service-specific, with different defaults. |
| `NODE_ENV` | Node services and Web build | Runtime for Node, build environment for Web. |

No application source consumes `REDIS_URL`. Do not add it to service templates until code begins using Redis.

## D. Required versus optional

### Needed for service startup or dependency initialization

- `DATABASE_URL`: User, Wallet, Transaction and Fraud have unsafe development localhost fallbacks; Payment requires a defined URL during Sequelize construction. Ledger does not consume `DATABASE_URL` and currently cannot start because its `sequelize` object is undefined.
- `KAFKA_BROKERS`: DLQ Processor, Fraud, Notification, Transaction. These services initialize Kafka before normal startup.
- `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`: Notification Service currently constructs a Twilio client at module load, so both are required to start even if SMS is not intended.
- `PORT` is optional everywhere; source/image defaults exist.

### Required for feature operation, not necessarily process startup

- `JWT_SECRET`: required for user auth, gateway verification and Notification Service’s signed contact-lookup requests. Its value must be consistent across those services.
- `USER_SERVICE_URL`, `WALLET_SERVICE_URL`, gateway route URLs, and `LEDGER_SERVICE_URL`: required for their corresponding inter-service calls; most source defaults point to localhost and are inappropriate for separate Kubernetes pods.
- `EMAIL_PASSWORD` and valid `EMAIL_USER`: needed for actual email delivery.
- `TWILIO_PHONE`: needed for successful SMS sends.
- `NIBSS_API_URL`: code has a mock URL fallback; configure the approved provider endpoint when using the account-validation feature.
- `VITE_API_URL`: correct value required for browser-to-API routing, even though a default permits the build to complete.

`FRAUD_THRESHOLD`, `HIGH_RISK_THRESHOLD`, `MAX_RETRIES`, `JWT_EXPIRE`, `RATE_LIMIT`, and the telemetry values are optional and have source defaults.

## E. Build-time versus runtime

| Phase | Variables | Notes |
|---|---|---|
| Web image build | `VITE_API_URL` | Dockerfile ARG/ENV passes this into Vite; value is embedded in the static bundle and is public. Rebuild to change it. |
| Web browser telemetry source references | `REACT_APP_SERVICE_NAME`, `REACT_APP_SERVICE_VERSION`, `REACT_APP_OTEL_ENDPOINT` | These names appear in source but are not exposed by Vite’s default `VITE_` prefix. The checked bundle’s empty-object lookups fall back; do not rely on setting these as build variables today. |
| Backend container runtime | All Node service variables | Node Dockerfiles define `NODE_ENV=production` and service-specific `PORT`; other configuration is runtime-injected. |
| Tool/platform supplied | `HOSTNAME`, `npm_package_version` | Platform or npm may provide these; source has hostname/version fallbacks. |

The Web bundle reads `import.meta.env.VITE_API_URL`. `process.env.REACT_APP_*` is not a functional Create React App convention in this Vite application. Vite also supplies `NODE_ENV=production` for a production build; do not set browser secrets in any `VITE_*` variable.

## F. Secret classification and production handling

| Variable | Classification | Production handling |
|---|---|---|
| `DATABASE_URL` | Sensitive when it contains credentials | Empty placeholder in templates. Store in Kubernetes Secret or external secret manager; scope a service-specific credential where possible. |
| `JWT_SECRET` | Signing secret | Empty placeholder. Store as Secret/ExternalSecret; same secret value for User, Gateway and Notification under current architecture, projected only to those workloads. |
| `EMAIL_PASSWORD` | Credential | Empty placeholder. Secret/ExternalSecret; only Notification Service. |
| `TWILIO_AUTH_TOKEN` | Credential | Empty placeholder. Secret/ExternalSecret; only Notification Service. |
| `TWILIO_ACCOUNT_SID` | Sensitive account identifier | Empty placeholder. Keep with Twilio integration secret configuration; only Notification Service. |
| Service URLs, broker addresses, thresholds, ports, log/telemetry values, email sender and Twilio phone | Non-sensitive configuration | Kubernetes ConfigMap or workload settings. |
| `VITE_API_URL` | Public build-time configuration | Docker build argument/environment; never a secret. |

No application AWS SDK/IAM/S3/SQS/SNS/Secrets Manager/Parameter Store/KMS access was found. Do not add static AWS credentials to service env files. AWS OIDC roles in CI workflows are deployment credentials, not application runtime settings. If future application code requires AWS APIs, use workload identity/role association rather than access-key environment variables.

## G. Infrastructure dependencies

- **PostgreSQL:** five services consume `DATABASE_URL`: User, Wallet, Transaction, Fraud and Payment. Ledger's intended persistence is not currently wired to an exported Sequelize instance. The checked-in examples use a shared database URL; the repository does not establish production database isolation or credentials.
- **Kafka:** Transaction, Fraud, Notification and DLQ Processor consume `KAFKA_BROKERS`. The checked-in Compose cluster is plaintext; application source has no dedicated Kafka credential variables.
- **Redis:** Compose starts Redis and sets `REDIS_URL` on User Service, but application source has no Redis consumer.
- **Service discovery:** gateway/backend URLs use internal hostnames in Compose. Kubernetes Service DNS values must be supplied for those calls.
- **External provider:** Payment uses `NIBSS_API_URL` and defaults to `nibss-mock:3007`; this is not evidence of a real production integration.
- **Observability:** Node telemetry defaults to `otel-collector:4317` and metrics port 9464. Actual collector/Prometheus availability is external.
- **AWS:** no application AWS resource dependency identified. CI deployment workflows’ AWS OIDC assumptions are separate.

## H. Outstanding issues and root environment files

1. Notification’s Twilio client construction makes its credentials startup-required even when SMS is not being used.
2. Payment’s Kafka event publishing is not initialized by its entrypoint; `KAFKA_BROKERS` is therefore excluded from its template.
3. User, Wallet, Transaction and Fraud contain hardcoded development localhost database fallbacks; the templates leave `DATABASE_URL` empty and explicitly warn to provide it. Payment has no fallback.
4. Gateway and Notification JWT fallbacks are unsafe/inconsistent with User Service’s no-fallback behavior. A real common value is required for these flows.
5. Web `REACT_APP_*` settings do not work as build-time inputs under the present Vite setup. Only `VITE_API_URL` is included in the Web template.
6. `services/ledger-service/src/models/index.js` exports `LedgerEntry` only, while its entrypoint expects a `sequelize` export and calls `sequelize.authenticate()`. This makes startup fail regardless of environment configuration; it is a discrepancy from `ENVIRONMENT_VARIABLE_DISCOVERY_REPORT.md` and the Ledger template therefore intentionally omits `DATABASE_URL`.
7. `REDIS_URL`, gateway `LEDGER_SERVICE_URL`, `MAX_RETRIES` for Fraud/Notification, `LOGS_JSON`, and `OTEL_EXPORTER_OTLP_PROTOCOL` occur in root examples or Compose but are not consumed by those application paths.
8. No Kubernetes/Helm/Terraform manifests were found in this repository. Staging/Production GitOps data is external and could not be reconciled.
9. All backend `/health` endpoints return static process health, not dependency readiness.

The existing root [`.env.example`](.env.example) and [`.env.examplenew`](.env.examplenew) remain untouched. They are generic local/Compose-era references; the first contains mixed service values and a YAML-like fragment, and the second is an alternate localhost-oriented template. Docker Compose has its own explicit environment configuration and does not automatically load the new per-service `.env.example` files. No loading behavior was changed.

Per-service examples are not automatically loaded: copy a chosen `.env.example` to `.env` in the relevant working directory if using the existing dotenv convention. DLQ Processor does not call `dotenv.config()`; its process environment must be supplied by the shell/container. These files contain placeholders only and are not production Secret resources.

### Validation boundaries

Nx inventory and source references were rechecked against the current checkout. These templates document configuration only; they do not prove that the configured database, Kafka, SMTP, Twilio, NIBSS, Kubernetes or telemetry infrastructure exists or is reachable.
