ARG NODE_IMAGE=node:24.17.0-bookworm-slim@sha256:862263c612aa437e3037674b85419622a9d93bff80aa1eee5398dfe686375532
ARG RUNTIME_NODE_IMAGE=gcr.io/distroless/nodejs24-debian13:nonroot-amd64@sha256:6bbd086c34ff57d3ab3cfa860cec7da9f92da7ace05129aee319f34d217e3a1d
ARG RUNTIME_SANITIZER_IMAGE=ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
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

FROM ${NODE_IMAGE} AS production-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor/jenfu-local-data-service-1.0.1.tgz ./vendor/jenfu-local-data-service-1.0.1.tgz
RUN npm ci --omit=dev

FROM ${RUNTIME_NODE_IMAGE} AS runtime-base

FROM ${RUNTIME_SANITIZER_IMAGE} AS runtime-sanitizer
# Keep Node standalone. Build an allowlisted Noble runtime with its real package inventory.
COPY --from=runtime-base /nodejs/bin/node /rootfs/nodejs/bin/node
COPY --from=runtime-base /etc/ssl/certs/ca-certificates.crt /rootfs/etc/ssl/certs/ca-certificates.crt
COPY --from=runtime-base /usr/share/zoneinfo /rootfs/usr/share/zoneinfo
ADD https://security.ubuntu.com/ubuntu/pool/main/g/glibc/libc6_2.39-0ubuntu8.14_amd64.deb /tmp/libc6_2.39-0ubuntu8.14_amd64.deb
RUN set -eu; cd /tmp; \
    echo 'd8a19cfaa7f524f8027ba84763c984c2ca1667cc73f22c8bf9b9f8160e1019b6  libc6_2.39-0ubuntu8.14_amd64.deb' | sha256sum -c -; \
    dpkg-deb -x libc6_2.39-0ubuntu8.14_amd64.deb /tmp/patched; \
    dir=/usr/lib/x86_64-linux-gnu; \
    mkdir -p /rootfs$dir /rootfs/lib64 /rootfs/var/lib/dpkg /rootfs/tmp; \
    chmod 1777 /rootfs/tmp; ln -s usr/lib /rootfs/lib; \
    for lib in ld-linux-x86-64.so.2 libc.so.6 libm.so.6 libdl.so.2 libpthread.so.0 librt.so.1 libresolv.so.2 libnss_dns.so.2 libnss_files.so.2; do cp -L /tmp/patched$dir/$lib /rootfs$dir/; done; \
    ln -s $dir/ld-linux-x86-64.so.2 /rootfs/lib64/ld-linux-x86-64.so.2; \
    cp -L $dir/libgcc_s.so.1 $dir/libstdc++.so.6 /rootfs$dir/; \
    cp -L /etc/os-release /etc/nsswitch.conf /rootfs/etc/; \
    echo 'nonroot:x:65532:65532:nonroot:/tmp:/sbin/nologin' > /rootfs/etc/passwd; \
    echo 'nonroot:x:65532:' > /rootfs/etc/group; \
    { dpkg-query -s libgcc-s1 libstdc++6; echo; dpkg-deb -f libc6_2.39-0ubuntu8.14_amd64.deb | sed '1a Status: install ok installed'; } > /rootfs/var/lib/dpkg/status
COPY --from=runtime-base /var/lib/dpkg/status.d/ca-certificates /rootfs/var/lib/dpkg/status.d/ca-certificates
COPY --from=runtime-base /var/lib/dpkg/status.d/tzdata /rootfs/var/lib/dpkg/status.d/tzdata
COPY --from=runtime-base /var/lib/dpkg/status.d/tzdata-legacy /rootfs/var/lib/dpkg/status.d/tzdata-legacy


# Exact unused OS package closure; Node supplies its own TLS/crypto implementation.
RUN rm -f \
      /rootfs/usr/lib/x86_64-linux-gnu/libz.so.1 \
      /rootfs/usr/lib/x86_64-linux-gnu/libz.so.1.3.1 \
      /rootfs/var/lib/dpkg/status.d/zlib1g \
      /rootfs/var/lib/dpkg/status.d/zlib1g.md5sums \
      /rootfs/usr/lib/x86_64-linux-gnu/libssl.so.3 \
      /rootfs/usr/lib/x86_64-linux-gnu/libcrypto.so.3 \
      /rootfs/usr/lib/x86_64-linux-gnu/engines-3/afalg.so \
      /rootfs/usr/lib/x86_64-linux-gnu/engines-3/loader_attic.so \
      /rootfs/usr/lib/x86_64-linux-gnu/engines-3/padlock.so \
      /rootfs/var/lib/dpkg/status.d/libssl3t64 \
      /rootfs/var/lib/dpkg/status.d/libssl3t64.md5sums \
    && test ! -e /rootfs/usr/lib/x86_64-linux-gnu/libz.so.1 \
    && test ! -e /rootfs/usr/lib/x86_64-linux-gnu/libz.so.1.3.1 \
    && test ! -e /rootfs/var/lib/dpkg/status.d/zlib1g \
    && test ! -e /rootfs/var/lib/dpkg/status.d/zlib1g.md5sums \
    && test ! -e /rootfs/usr/lib/x86_64-linux-gnu/libssl.so.3 \
    && test ! -e /rootfs/usr/lib/x86_64-linux-gnu/libcrypto.so.3 \
    && test ! -e /rootfs/usr/lib/x86_64-linux-gnu/engines-3/afalg.so \
    && test ! -e /rootfs/usr/lib/x86_64-linux-gnu/engines-3/loader_attic.so \
    && test ! -e /rootfs/usr/lib/x86_64-linux-gnu/engines-3/padlock.so \
    && test ! -e /rootfs/var/lib/dpkg/status.d/libssl3t64 \
    && test ! -e /rootfs/var/lib/dpkg/status.d/libssl3t64.md5sums

FROM scratch AS runtime-smoke
COPY --from=runtime-sanitizer /rootfs /
COPY scripts/dev015-runtime-security-smoke.mjs scripts/dev015-aligned-new-loader-inspection.cjs /runtime-probes/
USER 65532:65532
RUN ["/nodejs/bin/node", "/runtime-probes/dev015-runtime-security-smoke.mjs", "--base-runtime"]

FROM scratch AS runner
COPY --from=runtime-sanitizer /rootfs /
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
