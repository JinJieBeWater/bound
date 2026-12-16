# Sourced by scripts/release.sh and .github/workflows/release.yml.
#
# A stable self-signed certificate keeps the app's designated requirement the same across updates; an ad hoc
# signature changes it with every build, so macOS forgets the 「文稿」 grant after each self-update.
#
#   signing_setup <p12 path> <password>   imports the identity into a temporary keychain at the front of the search
#                                         list; sets BUNSHO_SIGN_IDENTITY to its SHA-1 (an untrusted self-signed
#                                         certificate is not found by name, but codesign takes the hash)
#   signing_cleanup                       restores the search list and deletes the keychain; safe to call twice

signing_setup() {
  local p12="$1" password="$2"
  signing_keychain="${TMPDIR:-/tmp}/bunsho-signing-$$.keychain-db"
  signing_search_list="$(security list-keychains -d user | sed -e 's/^ *"//' -e 's/"$//')"
  local kcpass
  kcpass="$(openssl rand -hex 16)"
  security create-keychain -p "$kcpass" "$signing_keychain"
  security set-keychain-settings -lut 3600 "$signing_keychain"
  security unlock-keychain -p "$kcpass" "$signing_keychain"
  security import "$p12" -k "$signing_keychain" -P "$password" -T /usr/bin/codesign >/dev/null
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$kcpass" "$signing_keychain" >/dev/null
  # shellcheck disable=SC2046
  security list-keychains -d user -s "$signing_keychain" $(printf '%s\n' "$signing_search_list" | tr '\n' ' ')
  BUNSHO_SIGN_IDENTITY="$(security find-identity -p codesigning "$signing_keychain" | awk '/^ +1\)/ {print $2}')"
  [ -n "$BUNSHO_SIGN_IDENTITY" ] || { echo "signing: no identity in $p12" >&2; signing_cleanup; return 1; }
  export BUNSHO_SIGN_IDENTITY
}

signing_cleanup() {
  [ -n "${signing_keychain:-}" ] || return 0
  if [ -n "${signing_search_list:-}" ]; then
    # shellcheck disable=SC2046
    security list-keychains -d user -s $(printf '%s\n' "$signing_search_list" | tr '\n' ' ')
  fi
  security delete-keychain "$signing_keychain" 2>/dev/null || true
  signing_keychain=""
}

# Fails unless the signature verifies and its designated requirement names the certificate, not a cdhash.
signing_verify() {
  local app="$1"
  codesign --verify --deep --strict "$app"
  codesign -d -r- "$app" 2>&1 | grep -q 'designated =>.*certificate leaf' || { echo "signing: $app has no certificate-based designated requirement" >&2; return 1; }
}
