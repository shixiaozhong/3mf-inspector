#!/usr/bin/env bash
# Builds the macOS app, target/release/package/3MF Inspector.app, and a zip of it to hand out
# (3mf-inspector-<version>-macos-<arch>.zip). With --install, also copies the app to ~/Applications.
#
# The app is signed ad hoc for this Mac and is not notarized: another Mac asks to confirm it
# (System Settings › Privacy & Security › Open Anyway). It needs macOS 14 or later.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' nsh.json)
crate_version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -n 1)
if [ "$version" != "$crate_version" ]; then
  echo "nsh.json's version ($version) and Cargo.toml's ($crate_version) differ" >&2
  exit 1
fi

out=target/release/package
app="$out/3MF Inspector.app"
zip="$out/3mf-inspector-$version-macos-$(uname -m).zip"
rm -rf "$app" "$zip"
nsh package --target macos --out "$out"
# ditto keeps the bundle's symlinks, permissions and code signature, as Finder's Compress does.
ditto -c -k --keepParent "$app" "$zip"
echo "built $app"
echo "built $zip"

if [ "${1:-}" = "--install" ]; then
  mkdir -p "$HOME/Applications"
  rm -rf "$HOME/Applications/3MF Inspector.app"
  ditto "$app" "$HOME/Applications/3MF Inspector.app"
  echo "installed $HOME/Applications/3MF Inspector.app"
fi
