#!/usr/bin/env bash
# Prepares a release on this Mac, and publishes it.
#
#   scripts/release.sh 0.2.0           raise nsh.json to 0.2.0 (build + 1), check, package and sign the update as a
#                                      trial in dist/, then commit `chore(release): v0.2.0` and tag v0.2.0
#   scripts/release.sh publish 0.2.0   push main and the tag: CI (.github/workflows/release.yml) builds the release
#                                      from the tag and publishes it on GitHub
#
# The update key and the signing certificate stay out of the repository: ~/.config/bunsho/update.secret and
# signing.p12 + signing.password here, the secrets BUNSHO_UPDATE_KEY, BUNSHO_SIGN_P12 (base64) and BUNSHO_SIGN_PASSWORD in
# CI. Env BUNSHO_SIGN_P12 and BUNSHO_SIGN_PASSWORD take the place of the files.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
repo=JinJieBeWater/bunsho
key="${BUNSHO_UPDATE_KEY_FILE:-$HOME/.config/bunsho/update.secret}"
sign_p12="$HOME/.config/bunsho/signing.p12"
sign_password_file="$HOME/.config/bunsho/signing.password"
# nsh builds the app's Rust crates (nsh-icon) with cargo, which rustup leaves off PATH.
[ -d "$HOME/.cargo/bin" ] && export PATH="$HOME/.cargo/bin:$PATH"

die() { printf 'release: %s\n' "$*" >&2; exit 1; }
semver() { [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "a version is three numbers, such as 0.2.0, not '$1'"; }
on_clean_main() {
  [ "$(git branch --show-current)" = main ] || die "releases are made on main"
  [ -z "$(git status --porcelain)" ] || die "the working tree has changes; commit or stash them first"
}

if [ "${1:-}" = publish ]; then
  version="${2:-}"
  semver "$version"
  on_clean_main
  [ "$(git describe --exact-match --tags HEAD 2>/dev/null)" = "v$version" ] || die "HEAD is not v$version; run scripts/release.sh $version first"
  git push origin main "v$version"
  printf 'Pushed v%s. CI publishes it at https://github.com/%s/releases/tag/v%s\n' "$version" "$repo" "$version"
  exit 0
fi

version="${1:-}"
[ -n "$version" ] || die "usage: scripts/release.sh <version> | scripts/release.sh publish <version>"
semver "$version"
on_clean_main
git rev-parse -q --verify "refs/tags/v$version" >/dev/null && die "v$version is already tagged"
[ -f "$key" ] || die "no update key at $key"
if [ -n "${BUNSHO_SIGN_P12:-}" ]; then
  [ -n "${BUNSHO_SIGN_PASSWORD:-}" ] || die "BUNSHO_SIGN_P12 needs BUNSHO_SIGN_PASSWORD"
  sign_p12="$(mktemp -t bunsho-p12)"
  printf '%s' "$BUNSHO_SIGN_P12" | base64 -d > "$sign_p12"
  sign_password="$BUNSHO_SIGN_PASSWORD"
else
  [ -f "$sign_p12" ] && [ -f "$sign_password_file" ] || die "no signing certificate: $sign_p12 and $sign_password_file (or BUNSHO_SIGN_P12 and BUNSHO_SIGN_PASSWORD)"
  sign_password="$(cat "$sign_password_file")"
fi
bun build --help 2>/dev/null | grep -q -- '--aot' || die "bunsho-server compiles with --aot: Bun 1.5.0 canary or later (bun upgrade --canary)"

echo "› Checks"
(cd apps/desktop && nsh check)
(cd apps/server && bunx --bun vp test)

echo "› nsh.json to $version"
bun -e '
  const path = "apps/desktop/nsh.json";
  const app = await Bun.file(path).json();
  app.version = process.argv[1];
  app.build += 1;
  await Bun.write(path, JSON.stringify(app, null, 2) + "\n");
  console.log(`version ${app.version}, build ${app.build}`);
' "$version"

echo "› Package"
rm -rf apps/desktop/.nsh/out
# shellcheck source=signing.sh
. scripts/signing.sh
trap 'signing_cleanup; [ -z "${BUNSHO_SIGN_P12:-}" ] || rm -f "$sign_p12"' EXIT
signing_setup "$sign_p12" "$sign_password"
bun run --cwd apps/desktop build
out=apps/desktop/.nsh/out
signing_verify "$out/bunsho.app"
signing_cleanup

echo "› Update manifest (a trial: CI signs the published one)"
rm -rf dist && mkdir dist
archive="bunsho-$version-macos-aarch64.tar.gz"
cp "$out/$archive" dist/
cp "$out/$archive" dist/bunsho-macos-aarch64.tar.gz
nsh update-manifest "dist/$archive" --entry apps/desktop --key "$key" \
  --base-url "https://github.com/$repo/releases/download/v$version" -o dist
(cd dist && shasum -a 256 bunsho-*.tar.gz > SHA256SUMS)

git add apps/desktop/nsh.json
git commit -q -m "chore(release): v$version"
git tag -a "v$version" -m "bunsho $version"

echo
ls -l dist
printf '\nTagged v%s. Publish it with: scripts/release.sh publish %s\n' "$version" "$version"
