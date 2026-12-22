FROM node:24.20.0-alpine@sha256:e67514e5d0f6c46656005e1b693b2ec9d52e80b641307de684d4a015ba7a4eaf AS runtime

LABEL io.jenfu.dev014.admission-contract="source-bound-v1"

RUN apk upgrade --no-cache
WORKDIR /app
COPY infra/google-cloud/dev-040-production-release/migration-runner/package.json infra/google-cloud/dev-040-production-release/migration-runner/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
    && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx
COPY scripts/lib/dev012-production-migration-runner.mjs scripts/lib/dev012-production-migration-runner.mjs
COPY scripts/lib/dev058-role-policy-migration.mjs scripts/lib/dev058-role-policy-migration.mjs
COPY scripts/lib/dev059-fms-authority-migration.mjs scripts/lib/dev059-fms-authority-migration.mjs
COPY scripts/lib/dev057-projed-external-migration.mjs scripts/lib/dev057-projed-external-migration.mjs
COPY scripts/lib/dev057-projed-users-migration.mjs scripts/lib/dev057-projed-users-migration.mjs
COPY scripts/lib/dev070-fms-projection-current-migration.mjs scripts/lib/dev070-fms-projection-current-migration.mjs
COPY scripts/lib/dev070-canonical-write-migration.mjs scripts/lib/dev070-canonical-write-migration.mjs
COPY scripts/lib/dev057-projed-principal-migration.mjs scripts/lib/dev057-projed-principal-migration.mjs
COPY scripts/lib/dev025-release-notice-contract.mjs scripts/lib/dev025-release-notice-contract.mjs
COPY scripts/lib/dev025-release-notice-job.mjs scripts/lib/dev025-release-notice-job.mjs
COPY scripts/lib/release-notice-owner.mjs scripts/lib/release-notice-owner.mjs
COPY scripts/lib/dev070-unified-root-migration.mjs scripts/lib/dev070-unified-root-migration.mjs
COPY scripts/lib/dev060-fms-catalog-activation-migration.mjs scripts/lib/dev060-fms-catalog-activation-migration.mjs
COPY scripts/lib/dev070-administration-migration.mjs scripts/lib/dev070-administration-migration.mjs
COPY scripts/lib/orgmaster-production-database.mjs scripts/lib/orgmaster-production-database.mjs
COPY scripts/lib/dev012-orgmaster-production-data.mjs scripts/lib/dev012-orgmaster-production-data.mjs
COPY scripts/lib/dev049-production-admission.mjs scripts/lib/dev049-production-admission.mjs
COPY scripts/lib/orgmaster-pdm-publication.mts scripts/lib/orgmaster-pdm-revocation-wire.mts scripts/lib/orgmaster-fms-publication.mts scripts/lib/orgmaster-fms-revocation-wire.mts scripts/lib/
COPY scripts/lib/dev014-consumer-conformance.mjs scripts/lib/dev014-consumer-conformance.mjs
COPY scripts/dev040-production-migration-runner.mjs scripts/dev040-production-migration-runner.mjs
COPY scripts/dev057-production-pdm-publication-runner.mjs scripts/dev057-production-pdm-publication-runner.mjs
COPY scripts/lib/dev057-pdm-publication-control.mjs scripts/lib/dev057-pdm-publication-control.mjs
COPY scripts/dev070-production-enrollment-intent-runner.mjs scripts/dev070-production-enrollment-intent-runner.mjs
COPY scripts/dev014-production-lifecycle-readback.mjs scripts/dev014-production-lifecycle-readback.mjs
COPY scripts/lib/dev014-lifecycle-v2-readback.mjs scripts/lib/dev014-lifecycle-v2-readback.mjs
COPY scripts/dev049-production-admission-runner.mjs scripts/dev049-production-admission-runner.mjs
COPY scripts/dev014-production-managed-link-runner.mjs scripts/dev014-production-managed-link-runner.mjs
COPY scripts/dev014-production-login-fixture-runner.mjs scripts/dev014-production-login-fixture-runner.mjs
COPY scripts/dev014-production-login-authority-switch-runner.mjs scripts/dev014-production-login-authority-switch-runner.mjs

COPY scripts/dev038-platform-holding-server.mjs scripts/dev038-platform-holding-server.mjs

USER node
ARG SOURCE_REVISION
RUN echo "$SOURCE_REVISION" | grep -Eq '^[0-9a-f]{40}$'
ENV NODE_ENV=production SOURCE_REVISION=${SOURCE_REVISION}
LABEL org.opencontainers.image.revision=${SOURCE_REVISION}
ENTRYPOINT ["node", "scripts/dev040-production-migration-runner.mjs"]

COPY scripts/lib/dev070-governance-update-migration.mjs scripts/lib/dev070-governance-update-migration.mjs
COPY scripts/lib/dev070-app-admin-full-migration.mjs scripts/lib/dev070-app-admin-full-migration.mjs
COPY scripts/lib/dev057-projed-employee-link-migration.mjs scripts/lib/dev057-projed-employee-link-migration.mjs
COPY scripts/lib/dev057-central-employee-migration.mjs scripts/lib/dev057-central-employee-migration.mjs
COPY scripts/lib/dev057-central-employee-entries.mjs scripts/lib/dev057-central-employee-entries.mjs
COPY scripts/lib/dev057-governance-read-migration.mjs scripts/lib/dev057-governance-read-migration.mjs
COPY config/release/dev040-orgmaster-independent-production-v3.json config/release/dev040-orgmaster-independent-production-v3.json
COPY scripts/lib/dev057-login-performance-migration.mjs scripts/lib/dev057-login-performance-migration.mjs
COPY scripts/lib/dev057-erp-expense-migration.mjs scripts/lib/dev057-erp-expense-migration.mjs
COPY scripts/lib/dev057-projet-name-migration.mjs scripts/lib/dev057-projet-name-migration.mjs
COPY scripts/lib/dev057-unified-pdm-migration.mjs scripts/lib/dev057-unified-pdm-migration.mjs
COPY scripts/lib/dev057-projet-signin-migration.mjs scripts/lib/dev057-projet-signin-migration.mjs
COPY scripts/lib/dev060-local-session-policy-migration.mjs scripts/lib/dev060-local-session-policy-migration.mjs
COPY scripts/lib/dev038-grease-admin-migration.mjs scripts/lib/dev038-grease-admin-migration.mjs

COPY scripts/lib/dev074-ai-connection-migration.mjs scripts/lib/dev074-ai-connection-migration.mjs
COPY config/ai-app/production-v1.json config/ai-app/production-v1.json
