# Production Environment and Kubernetes Configuration Audit

## Executive conclusion

The repository has 11 releaseable services:

1. `api-gateway`
2. `dlq-processor`
3. `mock-service` (`services/mock-services/nibss-mock`)
4. `ledger-service`
5. `user-service`
6. `payment-service`
7. `wallet-service`
8. `transaction-service`
9. `notification-service`
10. `fraud-service`
11. `web`

All 11 cannot currently be proven production-ready solely with Kubernetes configuration. The code is largely able to consume supplied runtime configuration, but there are application-level gaps:

- **Confirmed blocker:** the web image uses `process.env` in browser code. Vite browser code should use `import.meta.env`; [`otel.js`](../services/web/src/otel.js) references `process.env.REACT_APP_*` and `process.env.NODE_ENV`, which may cause a browser `process is not defined` error.
- **Confirmed blocker:** the web Dockerfile copies `/app/services/web/build`, but the package script and Vite config produce `dist`/`build` consistently through `vite build --outDir build`. The Dockerfile's copy is internally consistent with the package script, so this is not a blocker with the current script. The Dockerfile also uses a build-time `VITE_API_URL`.
- **Confirmed gap:** the payment service defines Kafka publishing routes but never initializes or injects a Kafka service in [`src/index.js`](../services/payment-service/src/index.js). Payment events are therefore not published through that route until application code supplies the missing dependency.
- **Confirmed gap:** database startup behavior is inconsistent. Transaction, fraud, ledger, and wallet services fail or exit when database connectivity fails; payment logs database failures but continues serving; user, fraud, and wallet contain unsafe hardcoded localhost/development database fallbacks.
- **Confirmed gap:** Kafka services have required runtime broker configuration, but no in-repository environment schema or startup validation rejects missing or malformed values.
- **Confirmed gap:** no Kubernetes manifests, Helm charts, or Terraform files exist in this repository. The external GitOps repository is referenced by deployment workflows, but its contents are not available here.
- **Confirmed gap:** `/health` endpoints currently return static success and do not verify database or Kafka readiness.

## Inventory totals

- **Unique environment names found in application/shared-library source:** 34.
- **Direct service-level environment bindings found across the 11 services:** 50.
- **Additional names observed only in Docker Compose or environment examples:** `REDIS_URL`, `OTEL_EXPORTER_OTLP_PROTOCOL`, `LOGS_JSON`, and Kafka UI/database names for infrastructure containers.
- **Environment-validation schemas:** none for container environment variables. Joi is used only for request and Kafka message payload schemas.

## Master environment variable matrix

| Service | Variable | Required in production | Secret | Source | Purpose |
|---|---|---:|---:|---|---|
| api-gateway | `PORT` | No | No | Docker/runtime ConfigMap | HTTP listen port |
| api-gateway | `JWT_SECRET` | Yes | Yes | Kubernetes Secret/ExternalSecret | Verify and share JWT authentication |
| api-gateway | `USER_SERVICE_URL` | Yes | No | ConfigMap | User service discovery |
| api-gateway | `WALLET_SERVICE_URL` | Yes | No | ConfigMap | Wallet service discovery |
| api-gateway | `TRANSACTION_SERVICE_URL` | Yes | No | ConfigMap | Transaction service discovery |
| api-gateway | `PAYMENT_SERVICE_URL` | Yes | No | ConfigMap | Payment service discovery |
| api-gateway | `FRAUD_SERVICE_URL` | Yes | No | ConfigMap | Fraud service discovery |
| api-gateway | `NOTIFICATION_SERVICE_URL` | Yes | No | ConfigMap | Notification service discovery |
| api-gateway | `LEDGER_SERVICE_URL` | Yes | No | ConfigMap | Ledger service discovery |
| dlq-processor | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| dlq-processor | `KAFKA_BROKERS` | Yes | No | ConfigMap | Shared Kafka bootstrap addresses |
| dlq-processor | `OTEL_*` shared variables | Optional | No | ConfigMap | Telemetry resource/exporter configuration |
| mock-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| ledger-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| ledger-service | `DATABASE_URL` | Yes | Yes | Secret/ExternalSecret | PostgreSQL ledger connection |
| ledger-service | `WALLET_SERVICE_URL` | Yes | No | ConfigMap | Wallet service discovery |
| user-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| user-service | `DATABASE_URL` | Yes | Yes | Secret/ExternalSecret | PostgreSQL user/session connection |
| user-service | `JWT_SECRET` | Yes | Yes | Secret/ExternalSecret | Sign and verify JWTs |
| user-service | `JWT_EXPIRE` | Optional | No | ConfigMap | JWT lifetime |
| user-service | `NODE_ENV` | Optional | No | ConfigMap/workload | Error/log behavior |
| payment-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| payment-service | `DATABASE_URL` | Yes | Yes | Secret/ExternalSecret | PostgreSQL payment connection |
| payment-service | `NIBSS_API_URL` | Conditional | No | ConfigMap | External NIBSS/mock account validation endpoint |
| payment-service | `KAFKA_BROKERS` | Conditional/feature | No | ConfigMap | Payment event producer when Kafka is initialized |
| wallet-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| wallet-service | `DATABASE_URL` | Yes | Yes | Secret/ExternalSecret | PostgreSQL wallet connection |
| transaction-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| transaction-service | `DATABASE_URL` | Yes | Yes | Secret/ExternalSecret | PostgreSQL transaction/outbox/inbox connection |
| transaction-service | `KAFKA_BROKERS` | Yes | No | ConfigMap | Transaction Kafka producer/consumer |
| transaction-service | `LEDGER_SERVICE_URL` | Yes | No | ConfigMap | Ledger callback service discovery |
| transaction-service | `MAX_RETRIES` | Optional | No | ConfigMap | Transaction retry count |
| notification-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| notification-service | `KAFKA_BROKERS` | Yes | No | ConfigMap | Notification Kafka consumer |
| notification-service | `JWT_SECRET` | Conditional | Yes | Secret/ExternalSecret | Internal user/wallet service calls |
| notification-service | `USER_SERVICE_URL` | Conditional | No | ConfigMap | User lookup for notifications |
| notification-service | `WALLET_SERVICE_URL` | Conditional | No | ConfigMap | Wallet lookup for notifications |
| notification-service | `EMAIL_USER` | Conditional | No | ConfigMap | SMTP sender account |
| notification-service | `EMAIL_PASSWORD` | Conditional | Yes | Secret/ExternalSecret | SMTP password |
| notification-service | `TWILIO_ACCOUNT_SID` | Conditional | Yes | Secret/ExternalSecret | Twilio SMS account |
| notification-service | `TWILIO_AUTH_TOKEN` | Conditional | Yes | Secret/ExternalSecret | Twilio SMS token |
| notification-service | `TWILIO_PHONE` | Conditional | No | ConfigMap | Twilio sender number |
| fraud-service | `PORT` | No | No | ConfigMap/workload | HTTP listen port |
| fraud-service | `DATABASE_URL` | Yes | Yes | Secret/ExternalSecret | PostgreSQL fraud-alert connection |
| fraud-service | `KAFKA_BROKERS` | Yes | No | ConfigMap | Fraud Kafka producer/consumer |
| fraud-service | `FRAUD_THRESHOLD` | Optional | No | ConfigMap | Fraud amount threshold |
| fraud-service | `HIGH_RISK_THRESHOLD` | Optional | No | ConfigMap | High-risk score threshold |
| web | `VITE_API_URL` | Yes | No | Docker build ARG | Browser API base URL |
| web | `REACT_APP_SERVICE_NAME` | Optional | No | Build-time public Vite value | Browser telemetry service name |
| web | `REACT_APP_SERVICE_VERSION` | Optional | No | Build-time public Vite value | Browser telemetry version |
| web | `REACT_APP_OTEL_ENDPOINT` | Optional | No | Build-time public Vite value | Browser trace endpoint |
| web | `NODE_ENV` | Optional | No | Build-time/public | Error/environment classification |

Shared infrastructure variables used by every Node telemetry-enabled workload:

| Variable | Required | Secret | Kubernetes source | Purpose |
|---|---:|---:|---|---|
| `OTEL_SERVICE_NAME` | Optional | No | ConfigMap | OTLP service name |
| `OTEL_SERVICE_VERSION` | Optional | No | ConfigMap | Telemetry version |
| `DEPLOYMENT_ENVIRONMENT` | Optional | No | ConfigMap/Downward API | Deployment environment name |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional | No | ConfigMap | OTLP trace collector endpoint |
| `OTEL_SERVICE_INSTANCE_ID` | Optional | No | Downward API/pod name | Unique telemetry instance |
| `PROMETHEUS_METRICS_PORT` | Optional | No | ConfigMap/workload | Prometheus metrics port |
| `HOSTNAME` | Optional | No | Kubernetes downward environment | Pod hostname; also has OS fallback |
| `NODE_ENV` | Optional | No | Workload `env` | Production/development behavior |
| `RATE_LIMIT` | Optional | No | ConfigMap | API Gateway requests per minute |

## Per-service configuration requirements

No dedicated per-service `.env` files exist and should not be added solely for Kubernetes. The existing root examples are local-development aids and are not suitable for production.

| Service | Dedicated `.env.example` | ConfigMap inputs | Secret inputs | External secret/IRSA needs |
|---|---|---|---|---|
| api-gateway | Not needed in production | URLs, port, rate limit | Shared JWT secret | None proven |
| dlq-processor | Not needed | Kafka brokers, port, telemetry | Kafka credentials only if secured externally | Kafka/SASL secret if used |
| mock-service | Not needed | Port | None | None |
| ledger-service | Not needed | Database host settings through URL, wallet URL, port, telemetry | Database URL | AWS managed PostgreSQL credentials if used |
| user-service | Not needed | Port, JWT expiry, telemetry | Database URL, JWT secret | AWS managed PostgreSQL credentials if used |
| payment-service | Not needed | NIBSS URL, port, telemetry, optional Kafka brokers | Database URL | AWS managed PostgreSQL credentials and external payment provider secret only if its integration is implemented |
| wallet-service | Not needed | Port, telemetry | Database URL | AWS managed PostgreSQL credentials if used |
| transaction-service | Not needed | Database/Kafka/ledger settings, retries, telemetry | Database URL | AWS managed PostgreSQL and Kafka credentials if secured |
| notification-service | Not needed | Kafka, service URLs, sender address/phone, telemetry | SMTP password, Twilio SID/token, JWT secret | External Secrets for notification credentials |
| fraud-service | Not needed | Kafka, thresholds, port, telemetry | Database URL | AWS managed PostgreSQL and Kafka credentials if secured |
| web | Build-time configuration only | `VITE_API_URL`, public telemetry values | None | None |

## Kubernetes mapping

- Use ConfigMaps for ports, internal DNS URLs, Kafka broker addresses, thresholds, retry counts, JWT expiry, service names, and public telemetry settings.
- Use Secrets or External Secrets for `DATABASE_URL`, `JWT_SECRET`, `EMAIL_PASSWORD`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and Kafka credentials if the broker uses authentication.
- Do not place database passwords or JWT secrets in ConfigMaps or Docker ARG/ENV.
- Use the Kubernetes Downward API for pod name/namespace values instead of generating unique names.
- `VITE_API_URL` must be supplied as a Docker build ARG and rebuilt for each environment/API URL. It cannot be changed reliably after the image is built.
- Kubernetes native settings should manage replicas, resources, probes, service accounts, pod security context, PDBs, HPA, network policy, and termination handling.
- The `/health` endpoints are liveness-only static responses. Production readiness should require actual dependency checks, but that is an application change and is not currently proven necessary for configuration only.

## Dependency matrix

| Service | PostgreSQL | Kafka producer | Kafka consumer | Redis code dependency | Internal HTTP dependencies | External API |
|---|---|---|---|---|---|---|
| api-gateway | No | No | No | No | user, wallet, transaction, payment, fraud, notification, ledger | No |
| dlq-processor | No | No | DLQ topics | No | No | No |
| mock-service | No | No | No | No | No | Mock NIBSS |
| ledger-service | Yes | No | No | No | wallet | No |
| user-service | Yes | No | No | No | No | No |
| payment-service | Yes | Intended, currently uninitialized | No | No | mock/NIBSS | NIBSS or mock |
| wallet-service | Yes | No | No | No | No | No |
| transaction-service | Yes | Yes | `transactions` | No | ledger | No |
| notification-service | No | DLQ only | transaction/payment/fraud topics | No | user, wallet | SMTP, Twilio |
| fraud-service | Yes | Yes | transaction-derived topic | No | No | No |
| web | No | No | No | No | api-gateway | Browser only |

Redis is provisioned in Docker Compose and documented in `.env.example`, but no application source reads `REDIS_URL`. It should not be added to workloads unless application code is changed or another runtime dependency is introduced.

## Gap analysis

| Severity | Finding | Evidence | Impact | Required action |
|---|---|---|---|---|
| Critical | Browser telemetry uses `process.env` | [`otel.js`](/workspaces/portfolio/fintech-platform/services/web/src/otel.js) | The frontend may fail at runtime when `process` is unavailable | Replace browser-only variables with `import.meta.env.*`, or prove Vite replaces these exact expressions |
| Critical | `JWT_SECRET` fallback differs across services | Gateway, user, and notification contain hardcoded/dev secrets | Inter-service auth can succeed in development while failing or accepting the wrong identity in production | Supply one explicitly managed shared secret only to services that verify internal JWTs |
| High | Database URLs contain unsafe localhost/password fallbacks | User, wallet, ledger, fraud, and transaction models | Misconfiguration can silently connect to localhost or embedded development credentials | Require `DATABASE_URL` at startup and remove unsafe production fallback |
| High | Payment service does not initialize Kafka | [`payment-service/src/index.js`](/workspaces/portfolio/fintech-platform/services/payment-service/src/index.js) | Payment initiation events are not published even if Kafka is configured | Initialize/inject Kafka in application code if payment events are required |
| High | No Kubernetes manifests or Helm charts in repository | Repository-wide infrastructure search | GitOps values, probes, resources, network policy and secret references cannot be reconciled here | Reconcile against the external GitOps repository before deployment |
| High | No environment-variable startup schema | No Joi/central config validation for process variables | Missing broker/database/secret values may fail late or use unsafe fallbacks | Add startup validation if application-level enforcement is desired; configuration alone cannot guarantee this |
| Medium | Health endpoints are shallow | Every backend exposes `/health` returning static success | Kubernetes readiness may report healthy despite unavailable database/Kafka | Replace readiness logic with dependency checks or configure liveness/readiness separately |
| Medium | Notification credentials are optional in code | Email/Twilio branches are conditional | Email/SMS may silently remain disabled | Explicitly supply and validate credentials for enabled notification channels |
| Medium | Redis is documented but unused | Docker Compose and `.env.example` mention Redis | No runtime requirement is proven | Do not provision Redis for the application unless required by future code |
| Medium | OpenTelemetry variables have no validation | Shared telemetry module provides fallbacks | Invalid URLs/ports may fail at startup or during telemetry export | Supply ConfigMap values and validate URL/port formats |
| Medium | `NIBSS_API_URL` fallback targets a mock | Payment route defaults to `nibss-mock:3007` | Production may call or depend on the mock service unless overridden | Supply the real approved provider URL in production and ensure mock is not production-exposed |
| Medium | Docker Compose contains hardcoded database credentials | [`docker-compose.yaml`](../docker-compose.yaml) | Development credentials must not be reused or copied to production | Keep compose credentials local only; use External Secrets in production |
| Medium | `.env.example` and `.env.examplenew` contain inconsistent values and embedded example credentials | Root environment files | Developers may configure the wrong URL or service list | Treat these as local examples; reconcile only after external GitOps inventory |
| Low | `LOGS_JSON`, `OTEL_EXPORTER_OTLP_PROTOCOL`, and `REDIS_URL` appear in examples but are not consumed by traced source | Environment examples | They may mislead operators into provisioning nonexistent configuration | Mark as deprecated/unconsumed or implement a real consumer |

## Production deployment checklist

- [ ] External GitOps repository and Terraform inventory are available.
- [ ] PostgreSQL infrastructure and database credentials exist for user, wallet, ledger, fraud, transaction, and payment.
- [ ] Kafka/Redpanda broker infrastructure exists and broker addresses are configured.
- [ ] DLQ, fraud, transaction, notification, and Kafka consumer groups are deployed once per intended replica model.
- [ ] JWT signing secret is identical between user service and JWT-verifying services.
- [ ] Internal DNS names match each Kubernetes Service.
- [ ] Mock NIBSS service is excluded or disabled in production.
- [ ] Real NIBSS/payment provider configuration is supplied, if required.
- [ ] SMTP and/or Twilio credentials are supplied only if enabled.
- [ ] OpenTelemetry collector and metrics endpoint are reachable.
- [ ] Web `VITE_API_URL` is set at image build time for each environment.
- [ ] Kubernetes Secrets or External Secrets are configured rather than literal secret values.
- [ ] Readiness and liveness probes exist and readiness checks dependency availability.
- [ ] Database migrations run before or safely with service startup.
- [ ] Replica resources, PDBs, HPA, network policy, security context and service accounts are configured.

## Validation performed

- Inspected all service directories and Dockerfiles.
- Restored workspace dependencies with `pnpm install --frozen-lockfile`.
- Parsed repository source for `process.env`, `import.meta.env`, config loaders, database URLs, service URLs and Kafka dependencies.
- Located and inspected Docker Compose, Dockerfiles, Nx projects and environment examples.
- Searched for Kubernetes/Helm/Terraform manifests; none were present.
- Built the web project successfully with `pnpm --filter web run build`.
- Typechecked the web project successfully with `pnpm nx typecheck web`.
- Ran `pnpm nx test payment-service`, `pnpm nx test transaction-service`, and `pnpm nx test web`; all three passed.
- Ran `git diff --check`.

The web build emitted Tailwind `@tailwind` at-rule warnings through lightningcss but completed successfully. These warnings do not establish runtime readiness.

## Remaining production prerequisites

Before production deployment, provide:

1. PostgreSQL endpoints and credentials.
2. Kafka broker endpoints and, where applicable, authentication credentials.
3. Shared JWT secret and internal service DNS names.
4. Notification provider credentials for enabled channels.
5. Approved external payment API URL/credentials.
6. OpenTelemetry endpoint and environment metadata.
7. External GitOps/Kubernetes manifests and Terraform state not included in this repository.
8. Application fixes for browser telemetry and payment Kafka initialization.
