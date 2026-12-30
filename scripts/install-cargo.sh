#!/bin/sh
# Install only the project binary. Leave rustup, its proxies and OS services alone.
set -eu
version=$1
dest=$2
case "$(uname -s)" in
    Darwin) os=apple-darwin ;;
    Linux) os=unknown-linux-gnu ;;
    *) echo "Unsupported OS. Set CARGO to a local huacnlee/cargo executable." >&2; exit 1 ;;
esac
case "$(uname -m)" in
    arm64|aarch64) arch=aarch64 ;;
    x86_64|amd64) arch=x86_64 ;;
    *) echo "Unsupported CPU architecture" >&2; exit 1 ;;
esac

asset="cargo-$version-$arch-$os.tar.gz"
mkdir -p "$(dirname "$dest")"
work=$(mktemp -d "$(dirname "$dest")/.install.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
echo "Installing huacnlee/cargo $version ($arch-$os)"
curl -fsSL --retry 3 "https://github.com/huacnlee/cargo/releases/download/v$version/$asset" -o "$work/$asset"
grep -F "  $asset" "$(dirname "$0")/cargo.sha256" > "$work/checksums"
(
    cd "$work"
    if command -v sha256sum >/dev/null; then
        sha256sum -c checksums
    else
        shasum -a 256 -c checksums
    fi
    tar -xzf "$asset" cargo
    chmod 755 cargo
    touch cargo
    ./cargo --version
)
mv -f "$work/cargo" "$dest"
