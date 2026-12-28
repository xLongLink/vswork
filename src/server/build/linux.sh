set -euo pipefail
cd "$(dirname "$0")/../../.."
arch=$(dpkg --print-architecture)
version=${GITHUB_REF_NAME:-}
[[ $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || version=v0
source_dir="../vscode-reh-web-linux-$(bun -p process.arch)"
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p dist "$root"/{DEBIAN,opt,usr/bin}
app="$root/opt/vswork-server"
cp -a "$source_dir" "$app"
cp LICENSE "$app/"
ln -s /opt/vswork-server/bin/work-server "$root/usr/bin/work-server"
cat > "$root/DEBIAN/control" <<EOF
Package: vswork-server
Version: $(bun -p 'require("./package.json").version')-${version#v}
Architecture: $arch
Maintainer: xLongLink <83017316+Sau1707@users.noreply.github.com>
Depends: libc6, libstdc++6, libatomic1, ca-certificates
Recommends: git
Description: VSWork browser editor and remote extension host
EOF
gzip=(gzip)
if command -v pigz >/dev/null; then gzip=(pigz -p 2); fi
tar -C "$root/opt" -cf - vswork-server | "${gzip[@]}" > "dist/VSWork-server-linux-$arch.tar.gz" &
archive=$!
status=0
dpkg-deb --root-owner-group --build "$root" "dist/VSWork-server-linux-$arch.deb" || status=$?
wait "$archive"
exit "$status"
