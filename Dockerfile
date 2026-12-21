ARG NODE_IMAGE=node:24.17.0-bookworm-slim@sha256:862263c612aa437e3037674b85419622a9d93bff80aa1eee5398dfe686375532
ARG RUNTIME_NODE_IMAGE=node:24.24.0-alpine3.25@sha256:315dfd2667ee8871f17e3ff68ceb3712a85c42f50356853103d1d341e7b5fb70
ARG SOURCE_REVISION=unknown
ARG SOURCE_TREE=unknown
ARG SOURCE_CREATED_AT=1970-01-01T00:00:00Z
ARG SOURCE_VERSION=unversioned
ARG SOURCE_STATE=unknown

FROM ${NODE_IMAGE} AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor/jenfu-local-data-service-1.0.1.tgz ./vendor/jenfu-local-data-service-1.0.1.tgz
RUN npm ci

FROM ${NODE_IMAGE} AS builder
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM ${RUNTIME_NODE_IMAGE} AS production-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor/jenfu-local-data-service-1.0.1.tgz ./vendor/jenfu-local-data-service-1.0.1.tgz
RUN npm ci --omit=dev

FROM ${RUNTIME_NODE_IMAGE} AS runtime-base
# Use signed Alpine packages with their package database in a shell-free root.
RUN mkdir -p /rootfs/etc/apk /rootfs/nodejs/bin /rootfs/tmp /packages \
    && chmod 1777 /rootfs/tmp \
    && cp -r /etc/apk/keys /rootfs/etc/apk/ \
    && apk fetch --no-cache --recursive --output /packages musl=1.2.6-r7 libgcc=15.2.0-r9 libstdc++=15.2.0-r9 ca-certificates-bundle=20261020-r0 tzdata=2026f-r0 \
    && apk --root /rootfs --initdb --no-network --no-scripts add /packages/*.apk \
    && cp -L /etc/os-release /etc/alpine-release /rootfs/etc/ \
    && printf 'nonroot:x:65532:65532:nonroot:/home/nonroot:/sbin/nologin\n' > /rootfs/etc/passwd \
    && printf 'nonroot:x:65532:\n' > /rootfs/etc/group \
    && mkdir -p /rootfs/home/nonroot && chown 65532:65532 /rootfs/home/nonroot \
    && cp /usr/local/bin/node /rootfs/nodejs/bin/node

FROM scratch AS runtime-smoke
COPY --from=runtime-base /rootfs /
COPY scripts/dev015-runtime-security-smoke.mjs scripts/dev015-aligned-new-loader-inspection.cjs /runtime-probes/
USER 65532:65532
RUN ["/nodejs/bin/node", "/runtime-probes/dev015-runtime-security-smoke.mjs", "--base-runtime"]

FROM scratch AS runner
COPY --from=runtime-base /rootfs /
ARG SOURCE_REVISION
ARG SOURCE_TREE
ARG SOURCE_CREATED_AT
ARG SOURCE_VERSION
ARG SOURCE_STATE
WORKDIR /app
ENV NODE_ENV=production \
    ORGMASTER_HOST=0.0.0.0 \
    ORGMASTER_PERSISTENCE_MODE=cloud-sql \
    PORT=8080
LABEL org.opencontainers.image.title="OrgMaster" \
      org.opencontainers.image.source="urn:jenfu:source:orgmaster" \
      org.opencontainers.image.revision="${SOURCE_REVISION}" \
      org.opencontainers.image.created="${SOURCE_CREATED_AT}" \
      org.opencontainers.image.version="${SOURCE_VERSION}" \
      com.jenfu.source-tree="${SOURCE_TREE}" \
      com.jenfu.source-state="${SOURCE_STATE}"
COPY --from=production-dependencies --chown=65532:65532 /app/node_modules ./node_modules
COPY --from=production-dependencies --chown=65532:65532 /app/package.json ./
COPY --from=builder --chown=65532:65532 /app/dist ./dist
COPY --from=builder --chown=65532:65532 /app/dist-server ./dist-server
COPY --from=builder --chown=65532:65532 /app/contracts ./contracts
COPY --from=builder --chown=65532:65532 /app/config/catalogs/ai-pdm-role-catalog.v5.json ./config/catalogs/ai-pdm-role-catalog.v5.json
COPY --from=builder --chown=65532:65532 /app/config/catalogs/ai-pdm-role-catalog.v6.json ./config/catalogs/ai-pdm-role-catalog.v6.json
COPY --from=builder --chown=65532:65532 /app/config/catalogs/ai-pdm-role-catalog.v7.json ./config/catalogs/ai-pdm-role-catalog.v7.json
COPY --from=builder --chown=65532:65532 /app/config/catalogs/ai-pdm-role-catalog.v8.json ./config/catalogs/ai-pdm-role-catalog.v8.json
COPY --chown=65532:65532 scripts/dev070-catalog-runtime-smoke.mjs ./scripts/dev070-catalog-runtime-smoke.mjs
RUN ["/nodejs/bin/node","scripts/dev070-catalog-runtime-smoke.mjs"]
COPY --chown=65532:65532 scripts/dev015-runtime-security-smoke.mjs scripts/dev015-aligned-new-loader-inspection.cjs ./scripts/
USER 65532:65532
RUN ["/nodejs/bin/node", "scripts/dev015-runtime-security-smoke.mjs"]
EXPOSE 8080
ENTRYPOINT ["/nodejs/bin/node"]
CMD ["dist-server/server.mjs"]
