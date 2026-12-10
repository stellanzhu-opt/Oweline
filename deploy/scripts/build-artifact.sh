#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT}"

HEAD_SHA="$(git rev-parse HEAD)"
SHA="${CANDIDATE_SHA:-${GITHUB_SHA:-${HEAD_SHA}}}"
if [[ "${HEAD_SHA}" != "${SHA}" ]]; then
  echo "candidate SHA does not match the checked-out commit: expected ${SHA}, got ${HEAD_SHA}" >&2
  exit 1
fi
DIST="${ROOT}/dist"
ARTIFACT_DIR="${DIST}/artifact"
ARTIFACT="${DIST}/oweline-web-${SHA}.tar.gz"

# NEXT_PUBLIC_* values are inlined into the bundle at build time. A local
# .env file would therefore bake a development origin into the production
# artifact: canonical links, the sitemap, the robots.txt and every OAuth or
# billing redirect would point at localhost. The build refuses to run with a
# local env file present and takes the origin from the environment instead.
# Next.js loads every .env* variant of the current NODE_ENV. Any of them
# would override the production origin that is baked into the artifact.
if compgen -G "${ROOT}/.env*" >/dev/null; then
  echo "a local env file is present; it would override the production origin baked into the artifact" >&2
  ls -1 "${ROOT}"/.env* >&2
  echo "move it out of the repository root before building a production artifact" >&2
  exit 1
fi
: "${NEXT_PUBLIC_APP_URL:?NEXT_PUBLIC_APP_URL must be set to the production origin, for example https://www.oweline.com}"
if ! [[ "${NEXT_PUBLIC_APP_URL}" =~ ^https://([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]([a-zA-Z0-9-]*[a-zA-Z0-9])?$ ]]; then
  echo "NEXT_PUBLIC_APP_URL must be an https:// origin, got: ${NEXT_PUBLIC_APP_URL}" >&2
  exit 1
fi
export NEXT_PUBLIC_APP_URL
export NEXT_OUTPUT_STANDALONE=1

# A stale artifact from an earlier run must not be uploaded alongside this
# run's output. The artifact directory is also removed again at the end.
rm -rf "${ARTIFACT_DIR}"
rm -f "${DIST}"/oweline-web-*.tar.gz "${DIST}"/oweline-web-*.tar.gz.sha256

pnpm install --frozen-lockfile
pnpm exec tsc --noEmit
# Vitest otherwise starts one worker per CPU core. On large hosts this exhausts
# PostgreSQL connections and makes several independent migration suites race.
pnpm test --maxWorkers=2
pnpm lint
pnpm build

rm -rf "${ARTIFACT_DIR}"
mkdir -p "${ARTIFACT_DIR}/.next" "${DIST}"
cp -a "${ROOT}/.next/standalone/." "${ARTIFACT_DIR}/"
rm -rf "${ARTIFACT_DIR}/.next/static"
cp -a "${ROOT}/.next/static" "${ARTIFACT_DIR}/.next/static"
cp -a "${ROOT}/public" "${ARTIFACT_DIR}/public"
cp -a "${ROOT}/drizzle" "${ARTIFACT_DIR}/drizzle"
cp -a "${ROOT}/drizzle.config.ts" "${ARTIFACT_DIR}/drizzle.config.ts"
cp -a "${ROOT}/drizzle.config.production.mjs" "${ARTIFACT_DIR}/drizzle.config.production.mjs"
cp -a "${ROOT}/scripts" "${ARTIFACT_DIR}/scripts"
cp -a "${ROOT}/package.json" "${ARTIFACT_DIR}/package.json"
cp -a "${ROOT}/pnpm-lock.yaml" "${ARTIFACT_DIR}/pnpm-lock.yaml"
cp -a "${ROOT}/deploy" "${ARTIFACT_DIR}/deploy"

# The built bundle is the thing that is served. A development origin inside
# it means canonical links, the sitemap and the OAuth redirects point at
# localhost, so the artifact is rejected before it can be published.
# http://localhost:3000 is the documented source-level fallback of the
# application and is inert once NEXT_PUBLIC_APP_URL is set, so only a
# different port indicates a real baked-in development origin.
STRAY_ORIGIN="$(grep -rhoE 'http://localhost:[0-9]+' "${ARTIFACT_DIR}/.next" 2>/dev/null \
  | sort -u | grep -v '^http://localhost:3000$' || true)"
if [[ -n "${STRAY_ORIGIN}" ]]; then
  echo "the built bundle contains a development origin:" >&2
  echo "${STRAY_ORIGIN}" >&2
  exit 1
fi
# The production origin has to be present, otherwise the bundle was built
# without the environment and every absolute link is broken.
if ! grep -rFq -- "${NEXT_PUBLIC_APP_URL}" "${ARTIFACT_DIR}/.next" 2>/dev/null; then
  echo "the built bundle does not contain ${NEXT_PUBLIC_APP_URL}" >&2
  exit 1
fi

tar -czf "${ARTIFACT}" -C "${ARTIFACT_DIR}" .
(
  cd "${DIST}"
  sha256sum "$(basename "${ARTIFACT}")" | tee "$(basename "${ARTIFACT}").sha256"
)
echo "artifact ready: ${ARTIFACT}"
