set -euo pipefail
arch=$(dpkg --print-architecture)
version=${GITHUB_REF_NAME:-}
[[ $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || version=v0
source_dir="../vscode-reh-web-linux-$(node -p process.arch)"
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p dist "$root"/{DEBIAN,opt,usr/bin}
app="$root/opt/vswork-server"
cp -a "$source_dir" "$app"
cp LICENSE.txt licenses/code-server.txt "$app/"
ln -s /opt/vswork-server/bin/work-server "$root/usr/bin/work-server"
cat > "$root/DEBIAN/control" <<EOF
Package: vswork-server
Version: $(node -p 'require("./package.json").version')-${version#v}
Architecture: $arch
Maintainer: xLongLink <83017316+Sau1707@users.noreply.github.com>
Depends: libc6, libstdc++6, libatomic1, ca-certificates
Recommends: git
Description: VSWork browser editor and remote extension host
EOF
dpkg-deb --root-owner-group --build "$root" "dist/VSWork-server-linux-$arch.deb"
tar -C "$root/opt" -czf "dist/VSWork-server-linux-$arch.tar.gz" vswork-server
