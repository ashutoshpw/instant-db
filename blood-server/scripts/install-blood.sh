#!/bin/sh
# Install the pinned Blood compiler (v0.0.26) into ~/.blood.
set -eu

ver=0.0.26
expected_linux_x86_64=48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6

platform=$(uname -sm)
case "$platform" in
  "Linux x86_64") host=linux-x86_64 ;;
  "Linux aarch64") host=linux-arm64 ;;
  "Darwin arm64") host=macos-arm64 ;;
  *)
    echo "no prebuilt Blood $ver for $platform" >&2
    exit 1
    ;;
esac

archive="blood-$ver-$host.tar.gz"
base="https://github.com/anomalyco/blood/releases/download/v$ver"
tmpdir=$(mktemp -d)
trap 'rm -rf "$tmpdir"' EXIT

curl -fsSL "$base/$archive" -o "$tmpdir/$archive"
curl -fsSL "$base/SHA256SUMS.txt" -o "$tmpdir/SHA256SUMS.txt"
(
  cd "$tmpdir"
  grep "  $archive\$" SHA256SUMS.txt > archive.sha256
  if command -v sha256sum >/dev/null; then
    sha256sum -c archive.sha256
  else
    shasum -a 256 -c archive.sha256
  fi
)

mkdir -p "$HOME/.blood"
tar -xzf "$tmpdir/$archive" -C "$HOME/.blood"
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"
blood --version
echo "Blood $ver installed. Add \$HOME/.blood to PATH if needed."
