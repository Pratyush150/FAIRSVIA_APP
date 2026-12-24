#!/usr/bin/env bash
# Store builds of the Android apps: rider + driver as Play App Bundles (.aab),
# admin as an APK (handed out directly, not listed on Play). Refuses to build
# unless everything a store build needs is set, then checks each file is
# signed with the upload key. See docs/play-store-release.md.
#
#   API_BASE_URL=https://api.fairsvia.com/api/v1 \
#   PRIVACY_URL=https://fairsvia.com/privacy TERMS_URL=https://fairsvia.com/terms \
#   FIREBASE_PROJECT_ID=... FIREBASE_SENDER_ID=... FIREBASE_API_KEY=... \
#   FIREBASE_APP_ID_RIDER=... FIREBASE_APP_ID_DRIVER=... \
#   tools/release/build-android.sh            # all three
#   tools/release/build-android.sh rider      # just one (rider|driver|admin)
#
# Optional: MARKET (default us: first launch is the US), SENTRY_DSN, BUILD_NUMBER (Play versionCode;
# default from pubspec), OUT (default dist/android), ALLOW_NO_PUSH=1 to build
# without Firebase (no push notifications; for a test upload only).
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT=$PWD

FLUTTER_BIN=${FLUTTER_BIN:-$(command -v flutter || echo /home/nova-robotics/tools/mobile-sdk/flutter/bin/flutter)}
export PATH="$(dirname "$FLUTTER_BIN"):$PATH"
APKSIGNER=${APKSIGNER:-$(ls -d "${ANDROID_HOME:-/home/nova-robotics/tools/mobile-sdk/Android/Sdk}"/build-tools/* 2>/dev/null | sort -V | tail -1)/apksigner}
KEYTOOL=${KEYTOOL:-$(command -v keytool || ls /home/nova-robotics/tools/mobile-sdk/jdks/*/bin/keytool | head -1)}

apps=("${@:-rider driver admin}")
read -r -a apps <<<"${apps[*]}"
MARKET=${MARKET:-us}
OUT=${OUT:-$ROOT/dist/android}

fail=()
need() { [[ -n "${!1:-}" ]] || fail+=("$1 is not set${2:+ ($2)}"); }

need API_BASE_URL "the live server, https://.../api/v1"
[[ "${API_BASE_URL:-}" == https://* ]] || fail+=("API_BASE_URL must start with https://")
need PRIVACY_URL "Play requires a public privacy policy"
need TERMS_URL
[[ "$MARKET" == in || "$MARKET" == us || "$MARKET" == uz ]] || fail+=("MARKET must be in, us or uz")
for a in "${apps[@]}"; do
  case $a in rider|driver|admin) ;; *) fail+=("unknown app '$a' (rider|driver|admin)");; esac
  [[ -e apps/${a}_app/android/key.properties ]] \
    || fail+=("apps/${a}_app/android/key.properties is missing: no upload key, Play would reject the build")
  if [[ $a != admin ]]; then
    [[ -s apps/${a}_app/android/secrets.properties ]] && grep -q '^MAPS_API_KEY=.\+' apps/${a}_app/android/secrets.properties \
      || fail+=("apps/${a}_app/android/secrets.properties has no MAPS_API_KEY: the map would be blank")
    if [[ -z "${ALLOW_NO_PUSH:-}" ]]; then
      up=$(tr '[:lower:]' '[:upper:]' <<<"$a")
      need FIREBASE_PROJECT_ID "push notifications; or ALLOW_NO_PUSH=1"
      need FIREBASE_SENDER_ID "push notifications; or ALLOW_NO_PUSH=1"
      need FIREBASE_API_KEY "push notifications; or ALLOW_NO_PUSH=1"
      need "FIREBASE_APP_ID_$up" "this app's own Firebase App ID; or ALLOW_NO_PUSH=1"
    fi
  fi
done
if ((${#fail[@]})); then
  printf 'Not building:\n' >&2; printf '  - %s\n' "${fail[@]}" | sort -u >&2
  exit 1
fi

mkdir -p "$OUT"
common=(
  "--dart-define=API_BASE_URL=$API_BASE_URL"
  "--dart-define=MARKET=$MARKET"
  "--dart-define=PRIVACY_URL=$PRIVACY_URL"
  "--dart-define=TERMS_URL=$TERMS_URL"
)
[[ -n "${SENTRY_DSN:-}" ]] && common+=("--dart-define=SENTRY_DSN=$SENTRY_DSN" "--dart-define=SENTRY_ENVIRONMENT=production")
[[ -n "${BUILD_NUMBER:-}" ]] && common+=("--build-number=$BUILD_NUMBER")

# The upload key's fingerprint, to check every output against.
props=apps/${apps[0]}_app/android/key.properties
prop() { grep "^$1=" "$props" | cut -d= -f2-; }
want=$("$KEYTOOL" -list -v -keystore "$(prop storeFile)" -storepass "$(prop storePassword)" -alias "$(prop keyAlias)" 2>/dev/null \
  | awk '/SHA256:/{print $2; exit}')

for a in "${apps[@]}"; do
  defs=("${common[@]}")
  if [[ $a != admin && -z "${ALLOW_NO_PUSH:-}" ]]; then
    up=$(tr '[:lower:]' '[:upper:]' <<<"$a"); appid_var="FIREBASE_APP_ID_$up"
    defs+=("--dart-define=FIREBASE_PROJECT_ID=$FIREBASE_PROJECT_ID" "--dart-define=FIREBASE_SENDER_ID=$FIREBASE_SENDER_ID"
           "--dart-define=FIREBASE_API_KEY=$FIREBASE_API_KEY" "--dart-define=FIREBASE_APP_ID=${!appid_var}")
  fi
  echo "== $a"
  if [[ $a == admin ]]; then
    (cd apps/admin_app && flutter build apk --release "${defs[@]}")
    file=apps/admin_app/build/app/outputs/flutter-apk/app-release.apk
    dest="$OUT/fairsvia-admin-release.apk"
  else
    ./tools/apk/release_apk.py "${a}_app" --bundle -- "${defs[@]}"
    file=apps/${a}_app/build/app/outputs/bundle/release/app-release.aab
    dest="$OUT/fairsvia-$a-release.aab"
  fi
  cp "$file" "$dest"
  # Signature check: .aab is jar-signed, .apk is v2/v3-signed.
  if [[ $dest == *.aab ]]; then
    got=$("$(dirname "$KEYTOOL")/keytool" -printcert -jarfile "$dest" | awk '/SHA256:/{print $2; exit}')
  else
    got=$("$APKSIGNER" verify --print-certs "$dest" | awk -F': ' '/SHA-256 digest/{print toupper($2); exit}' | sed 's/../&:/g; s/:$//')
  fi
  if [[ -z "$want" || "$got" != "$want" ]]; then
    echo "SIGNATURE MISMATCH for $dest: got '$got', upload key is '$want'" >&2
    exit 1
  fi
  echo "signed with the upload key: $dest ($(du -h "$dest" | cut -f1))"
done
echo "Done. Upload the .aab files in Play Console; the admin APK is for direct install."
