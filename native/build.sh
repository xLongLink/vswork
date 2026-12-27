set -euo pipefail
pnpm -C native install --frozen-lockfile --ignore-scripts
pnpm -C native run build
git diff --exit-code -- native/worktree.d.ts
pnpm -C native test
node native/package.mjs "$1"
