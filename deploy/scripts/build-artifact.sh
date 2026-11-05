#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT}"

SHA="${GITHUB_SHA:-$(git rev-parse --short HEAD)}"
DIST="${ROOT}/dist"
ARTIFACT_DIR="${DIST}/artifact"
ARTIFACT="${DIST}/oweline-web-${SHA}.tar.gz"

pnpm install --frozen-lockfile
pnpm exec tsc --noEmit
pnpm test
pnpm lint
NEXT_OUTPUT_STANDALONE=1 pnpm build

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

tar -czf "${ARTIFACT}" -C "${ARTIFACT_DIR}" .
(
  cd "${DIST}"
  sha256sum "$(basename "${ARTIFACT}")" | tee "$(basename "${ARTIFACT}").sha256"
)
echo "artifact ready: ${ARTIFACT}"
