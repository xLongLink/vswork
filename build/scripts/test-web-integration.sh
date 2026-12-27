#!/usr/bin/env bash
set -e

if [[ "$OSTYPE" == "darwin"* ]]; then
	realpath() { [[ $1 = /* ]] && echo "$1" || echo "$PWD/${1#./}"; }
	ROOT=$(dirname "$(dirname $(dirname $(realpath "$0")))")
else
	ROOT=$(dirname "$(dirname $(dirname $(readlink -f $0)))")
fi

cd $ROOT

if [ -z "$VSCODE_REMOTE_SERVER_PATH" ]
then
	echo "Using remote server out of sources for integration web tests"
else
	echo "Using $VSCODE_REMOTE_SERVER_PATH as server path for web integration tests"
fi

if [ ! -e 'test/integration/browser/out/index.js' ];then
	(cd test/integration/browser && bun run compile)
	bun run playwright-install
fi


# Tests in the extension host

echo
echo "### API tests (folder)"
echo
node test/integration/browser/out/index.js --workspacePath $ROOT/src/extensions/vscode-api-tests/testWorkspace --enable-proposed-api=vscode.vscode-api-tests --extensionDevelopmentPath=$ROOT/src/extensions/vscode-api-tests --extensionTestsPath=$ROOT/src/extensions/vscode-api-tests/out/singlefolder-tests "$@"

echo
echo "### API tests (workspace)"
echo
node test/integration/browser/out/index.js --workspacePath $ROOT/src/extensions/vscode-api-tests/testworkspace.code-workspace --enable-proposed-api=vscode.vscode-api-tests --extensionDevelopmentPath=$ROOT/src/extensions/vscode-api-tests --extensionTestsPath=$ROOT/src/extensions/vscode-api-tests/out/workspace-tests "$@"

echo
echo "### TypeScript tests"
echo
node test/integration/browser/out/index.js --workspacePath $ROOT/src/extensions/typescript-language-features/test-workspace --extensionDevelopmentPath=$ROOT/src/extensions/typescript-language-features --extensionTestsPath=$ROOT/src/extensions/typescript-language-features/out/test/unit "$@"

echo
echo "### Markdown tests"
echo
node test/integration/browser/out/index.js --workspacePath $ROOT/src/extensions/markdown-language-features/test-workspace --extensionDevelopmentPath=$ROOT/src/extensions/markdown-language-features --extensionTestsPath=$ROOT/src/extensions/markdown-language-features/out/test "$@"

echo
echo "### Emmet tests"
echo
node test/integration/browser/out/index.js --workspacePath $ROOT/src/extensions/emmet/test-workspace --extensionDevelopmentPath=$ROOT/src/extensions/emmet --extensionTestsPath=$ROOT/src/extensions/emmet/out/test "$@"

echo
echo "### Git tests"
echo
node test/integration/browser/out/index.js --workspacePath $(mktemp -d 2>/dev/null) --extensionDevelopmentPath=$ROOT/src/extensions/git --extensionTestsPath=$ROOT/src/extensions/git/out/test "$@"

echo
echo "### Ipynb tests"
echo
node test/integration/browser/out/index.js --workspacePath $(mktemp -d 2>/dev/null) --extensionDevelopmentPath=$ROOT/src/extensions/ipynb --extensionTestsPath=$ROOT/src/extensions/ipynb/out/test "$@"

echo
echo "### Configuration editing tests"
echo
node test/integration/browser/out/index.js --workspacePath $(mktemp -d 2>/dev/null) --extensionDevelopmentPath=$ROOT/src/extensions/configuration-editing --extensionTestsPath=$ROOT/src/extensions/configuration-editing/out/test "$@"
