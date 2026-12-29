set -euo pipefail
target=$1/out/vs/artcraft
test -d "$1/out/vs"
archive=${ARTCRAFT_ARCHIVE:-}
if [[ -z "$archive" ]]; then
	mkdir -p .build
	archive=$(mktemp .build/artcraft.XXXXXXXX)
	trap 'rm -f "$archive"' EXIT
fi
if [[ ! -s "$archive" ]]; then
	curl -fsSL --retry 4 https://github.com/xLongLink/vswork/releases/download/artcraft-1/artcraft.tar.gz -o "$archive"
fi
hash=$(bun -e 'const hash = new Bun.CryptoHasher("sha256"); for await (const chunk of Bun.stdin.stream()) hash.update(chunk); console.log(hash.digest("hex"))' < "$archive")
test "$hash" = 2b2858e49a96ac6d98c829a3fb99b787d712f1f6956186ac2f9a41370e9f952d
mkdir -p "$target"
tar -xzf "$archive" -C "$target"
test -s "$target/wordcraft/wordcraft_bg.wasm"
