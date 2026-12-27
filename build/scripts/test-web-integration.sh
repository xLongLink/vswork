#!/usr/bin/env bash
set -e

if [[ "$OSTYPE" == "darwin"* ]]; then
	realpath() { [[ $1 = /* ]] && echo "$1" || echo "$PWD/${1#./}"; }
	ROOT=$(dirname "$(dirname $(dirname $(realpath "$0")))")
else
	ROOT=$(dirname "$(dirname $(dirname $(readlink -f $0)))")
fi

cd "$ROOT"

if [ -z "$VSCODE_REMOTE_SERVER_PATH" ]
then
	echo "Using remote server out of sources for integration web tests"
else
	echo "Using $VSCODE_REMOTE_SERVER_PATH as server path for web integration tests"
fi

browser=chromium
for arg in "$@"; do
	case "$arg" in
		firefox|webkit|--browser=firefox|--browser=webkit) browser=${arg#*=} ;;
	esac
done
bun run --bun playwright install "$browser"

run_suite() {
	local extension="$ROOT/src/extensions/$1" workspace=$2 tests=$3
	shift 3
	echo "### ${extension##*/} ($tests)"
	bun test/integration/browser/src/index.ts --workspacePath "$workspace" \
		--extensionDevelopmentPath="$extension" --extensionTestsPath="$extension/out/$tests" "$@"
}

api="$ROOT/src/extensions/vscode-api-tests"
run_suite vscode-api-tests "$api/testWorkspace" singlefolder-tests --enable-proposed-api=vscode.vscode-api-tests "$@"
run_suite vscode-api-tests "$api/testworkspace.code-workspace" workspace-tests --enable-proposed-api=vscode.vscode-api-tests "$@"
run_suite typescript-language-features "$ROOT/src/extensions/typescript-language-features/test-workspace" test/unit "$@"
for name in markdown-language-features emmet; do
	run_suite "$name" "$ROOT/src/extensions/$name/test-workspace" test "$@"
done

workspaces=$(mktemp -d)
trap 'rm -rf "$workspaces"' EXIT
for name in git ipynb configuration-editing; do
	mkdir "$workspaces/$name"
	run_suite "$name" "$workspaces/$name" test "$@"
done
