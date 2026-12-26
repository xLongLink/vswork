#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

base=${1:-$(git merge-base origin/main HEAD)}
plan=$(mktemp -d)
trap 'rm -rf "$plan"' EXIT

plan_tests() {
	if [[ -z ${GITHUB_ACTIONS:-} || ! -x build/ripple/target/release/ripple ]]; then
		(cd build/ripple && cargo build --release --locked) || return 1
	fi
	build/ripple/target/release/ripple plan --config build/ripple/vscode.jsonc \
		--base "$base" --head HEAD --out-dir "$plan" > /dev/null || return 1
	jq -e '(.select | type == "boolean") and (.unit | type == "array") and
		(.integration.select | type == "boolean") and (.integration.files | type == "array")' "$plan/plan.json" > /dev/null
}

unit=()
integration=()
if plan_tests; then
	if jq -e '.select' "$plan/plan.json" > /dev/null; then
		# Exercise core and editor code even when Ripple selects no files.
		jq -r '(.unit + ["src/vs/base/test/common/arrays.test.ts", "src/vs/editor/test/common/core/range.test.ts"]) | unique[]' \
			"$plan/plan.json" > "$plan/unit.txt"
		unit=(--runList "$plan/unit.txt")
	fi
	if jq -e '.integration.select' "$plan/plan.json" > /dev/null; then
		jq -r '.integration.files[]' "$plan/plan.json" > "$plan/integration.txt"
		integration=(--runList "$plan/integration.txt")
	fi
else
	echo 'Ripple unavailable; running all core unit and integration tests.' >&2
fi

pnpm run gulp transpile-client-esbuild
bash build/artcraft/install.sh .
unset GIT_ASKPASS SSH_ASKPASS
for list in "${unit[1]:-}" "${integration[1]:-}"; do
	[[ -n $list ]] || continue
	while IFS= read -r file; do
		module=${file#src/}
		if [[ ! -s out/${module%.ts}.js ]]; then
			echo "Missing compiled test: $file" >&2
			exit 1
		fi
	done < "$list"
done

run_unit_tests() {
	"$@" --workers 2 "${unit[@]}" | tee "$plan/results.log"
	# The harness alone can pass its own unexpected-error check.
	if ! grep -Eq '([2-9]|[1-9][0-9]+) passing' "$plan/results.log"; then
		echo "No application tests passed in $1" >&2
		exit 1
	fi
}

run_unit_tests pnpm run test-node
run_unit_tests ./scripts/test.sh
if [[ ${#integration[@]} -eq 0 || -s $plan/integration.txt ]]; then
	./scripts/test-integration.sh --only-node-tests "${integration[@]}"
	./scripts/test-agent-host-e2e.sh --storage disk --jobs 2 "${integration[@]}"
fi
