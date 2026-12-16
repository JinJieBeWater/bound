#!/bin/sh
# Installs the published bunsho in /Applications, on a Mac with Apple silicon. Books and settings are left alone.
#   curl -fsSL https://raw.githubusercontent.com/JinJieBeWater/bunsho/main/install.sh | sh
#   sh install.sh --version 0.1.0 | --dir ~/Applications | --uninstall
set -eu

version="${BUNSHO_VERSION:-latest}"
destination="${BUNSHO_INSTALL_DIR:-/Applications}"
uninstall=0
usage() {
  printf '%s\n' 'Usage: install.sh [--version VERSION] [--dir DIRECTORY] [--uninstall]' \
    'Defaults: the latest release, in /Applications.'
}
while [ "$#" -gt 0 ]; do
  case "$1" in
    --version|--dir)
      [ "$#" -ge 2 ] || { usage >&2; exit 2; }
      if [ "$1" = --version ]; then version="$2"; else destination="$2"; fi
      shift 2 ;;
    --uninstall) uninstall=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
die() { printf 'bunsho: %s\n' "$*" >&2; exit 1; }
case "$(uname -s):$(uname -m)" in
  Darwin:arm64|Darwin:aarch64) ;;
  Darwin:*) die 'bunsho is built for Macs with Apple silicon only.' ;;
  *) die 'bunsho is a macOS app.' ;;
esac
repo=https://github.com/JinJieBeWater/bunsho
asset=bunsho-macos-aarch64.tar.gz
top=bunsho.app
files='Contents/MacOS/bunsho Contents/Info.plist Contents/Resources/nsh/assets/@bunsho/bunsho-server'
app="$destination/$top"
# What tells an app in the way apart from bunsho.
is_bunsho() { [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist" 2>/dev/null)" = dev.bunsho.app ]; }

if [ "$uninstall" = 1 ]; then
  [ -d "$app" ] || die "bunsho is not installed in $destination."
  is_bunsho "$app" || die "$app is not bunsho; nothing was removed."
  rm -rf "$app"
  printf 'Removed %s. Your books, and bunsho'"'"'s settings in ~/Library/Application Support/bunsho, were kept.\n' "$app"
  exit 0
fi

for tool in curl tar awk shasum; do command -v "$tool" >/dev/null || die "Required command missing: $tool"; done
download() { curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location "$@"; }
if [ "$version" = latest ]; then
  release_url="$(download --output /dev/null --write-out '%{url_effective}' "$repo/releases/latest")" \
    || die 'Could not reach GitHub to find the latest release.'
  version="${release_url##*/}"
  [ "$version" != releases ] || die "Could not find a release. See $repo/releases."
fi
version="${version#v}"
awk -v version="$version" 'BEGIN {exit !(version ~ /^[0-9]+\.[0-9]+\.[0-9]+$/)}' \
  || die 'Version must be a release version such as 0.1.0 or v0.1.0.'
base="$repo/releases/download/v$version"
work="$(mktemp -d "${TMPDIR:-/tmp}/bunsho-install.XXXXXXXX")"
trap 'rm -rf "$work"' 0
printf 'Downloading bunsho %s...\n' "$version"
download "$base/$asset" --output "$work/$asset" || die "Could not download $asset $version."
download "$base/SHA256SUMS" --output "$work/SHA256SUMS" || die "Could not download the checksums of $version."
expected="$(awk -v name="$asset" '$2 == name || $2 == "*" name { print $1 }' "$work/SHA256SUMS")"
[ "${#expected}" -eq 64 ] || die "Missing or invalid checksum for $asset"
case "$expected" in *[!a-fA-F0-9]*) die "Missing or invalid checksum for $asset" ;; esac
actual="$(shasum -a 256 "$work/$asset")"
[ "${actual%% *}" = "$expected" ] || die 'Checksum verification failed; nothing was installed.'

# Only files inside the app's one top-level directory.
tar -tzf "$work/$asset" > "$work/entries"
if ! awk -v top="$top" '!($0 == top || index($0, top "/") == 1) || /(^|\/)\.\.(\/|$)/ {bad=1} END {exit bad}' "$work/entries"; then
  die 'Release archive contains an unsafe path.'
fi

if [ -e "$app" ] && ! is_bunsho "$app"; then die "$app is not bunsho; nothing was replaced."; fi
mkdir -p "$destination" 2>/dev/null || die "Cannot create $destination."
[ -w "$destination" ] || die "Cannot write to $destination. Run it as an administrator, or pass --dir ~/Applications."
# Unpack beside the app, so putting it in place is a rename.
staging="$(mktemp -d "$destination/.bunsho-install.XXXXXXXX")"
trap 'rm -rf "$work" "${staging:-}"' 0
tar -xzf "$work/$asset" -C "$staging"
for file in $files; do
  [ -f "$staging/$top/$file" ] || die "Release archive is missing $file."
done
codesign --verify --deep --strict "$staging/$top" 2>/dev/null || die 'The app in the release is not signed as built; nothing was installed.'
# Replace the app as a unit; put the previous version back if that fails.
previous="$staging/previous"
if [ -e "$app" ]; then mv "$app" "$previous"; fi
if ! mv "$staging/$top" "$app"; then
  if [ -e "$previous" ]; then mv "$previous" "$app"; fi
  die 'Could not replace the installed app; the previous version was kept.'
fi
printf 'Installed bunsho %s in %s\nOpen it from Finder or Spotlight. bunsho updates itself from then on.\n' "$version" "$app"
