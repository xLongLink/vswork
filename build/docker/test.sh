set -euo pipefail
image=${1:-vswork:test}
docker run --rm --entrypoint /opt/vswork-server/node "$image" -e 'require("/opt/vswork-server/node_modules/node-pty").spawn("/bin/true", []).onExit(e => process.exitCode = e.exitCode)'
container=$(docker run -d -p 127.0.0.1::8080 "$image" --connection-token smoke-test)
trap 'docker rm -f "$container" >/dev/null' EXIT
url=http://$(docker port "$container" 8080/tcp)/
html=$(curl --retry 12 --retry-delay 2 --retry-all-errors -fsSL -b '' "${url}?tkn=smoke-test")
grep -q 'vscode-workbench' <<< "$html"
test "$(curl -s -o /dev/null -w '%{http_code}' "$url")" = 403
