set -eu
app=$1
deb_arch=$2
root=$(mktemp -d .build/desktop-package.XXXXXXXX)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root"/{DEBIAN,opt,usr/bin,usr/share/applications,usr/share/pixmaps}
cp -a "$app" "$root/opt/vswork"
chmod 4755 "$root/opt/vswork/chrome-sandbox"
ln -s /opt/vswork/bin/work "$root/usr/bin/work"
cp src/desktop/resources/linux/code.png "$root/usr/share/pixmaps/vswork.png"
sed -e 's/@@NAME_LONG@@/VSWork/g;s/@@NAME@@/work/g;s|@@EXEC@@|/opt/vswork/work|g;s/@@ICON@@/vswork/g;s/@@DESKTOP_NAME@@/io.github.sau1707.vswork/g' src/desktop/packaging/linux/code.desktop > "$root/usr/share/applications/io.github.sau1707.vswork.desktop"
cat > "$root/DEBIAN/control" <<EOF
Package: vswork
Version: $(bun -p 'require("./package.json").version')-${VSWORK_VERSION:-0}
Architecture: $deb_arch
Maintainer: Sau1707 <83017316+Sau1707@users.noreply.github.com>
Depends: libgtk-3-0, libnss3, libasound2 | libasound2t64, libgbm1, libxkbfile1, libsecret-1-0, libxss1, libxshmfence1, libnotify4, xdg-utils
Description: VSWork source code editor
EOF
dpkg-deb --root-owner-group --build "$root" "dist/VSWork-linux-$deb_arch.deb"
"$root/opt/vswork/bin/work" --version
