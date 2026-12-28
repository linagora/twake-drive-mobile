#!/usr/bin/env bash
set -uo pipefail

# Runs the flows against the disposable instance, one `maestro test` per flow,
# in a shuffled order: a flow that only passes after another one shows up as a
# failure instead of hiding behind the order.
#
# Usage: e2e/scripts/run-flows.sh [flow or directory…]
# Env: INSTANCE_DOMAIN, INSTANCE_PASSPHRASE, STACK_CONTAINER, and optionally
# PLATFORM (android by default, or ios), MAESTRO_DEVICE (a udid), E2E_SEED to
# replay an order, REPORTS_DIR for the JUnit reports, MAESTRO_ENV for extra
# `-e NAME=value` pairs, E2E_FLOW_TIMEOUT for the deadline of one flow
# (12m by default, any `timeout` duration).

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
FLOWS_DIR="$ROOT/e2e/maestro/flows"
REPORTS="${REPORTS_DIR:-/tmp/maestro-reports}"
SEED="${E2E_SEED:-$RANDOM}"
PLATFORM="${PLATFORM:-android}"
FLOW_TIMEOUT="${E2E_FLOW_TIMEOUT:-12m}"
# macOS has no `timeout`; Homebrew coreutils installs it as `gtimeout`.
TIMEOUT_BIN="$(command -v timeout || command -v gtimeout || true)"
[ -n "$TIMEOUT_BIN" ] || echo "::warning::no timeout/gtimeout found, flows run without a deadline"
SKIPPED_TAGS='login|ci-login|setup|preauth|shipped|visual|ios-files|onlyoffice|skip|store-screenshots'
# airplane mode and DocumentsUI only exist on Android
[ "$PLATFORM" = ios ] && SKIPPED_TAGS="$SKIPPED_TAGS|android"
DEVICE_ARGS=(--platform "$PLATFORM")
[ -n "${MAESTRO_DEVICE:-}" ] && DEVICE_ARGS+=(--udid "$MAESTRO_DEVICE")

mkdir -p "$REPORTS"

token() {
  docker exec "$STACK_CONTAINER" cozy-stack instances token-cli "$INSTANCE_DOMAIN" io.cozy.files io.cozy.contacts |
    tr -d '\r\n'
}

# A signed-in session for subflows/restoreSession.yaml, as base64url JSON: a
# client registered the way the app registers one, and tokens the stack mints
# for it, so signing back in skips the browser. A logout unregisters the
# client, which is why each restore gets its own.
session() {
  local client id access refresh
  client="$(curl -fsS http://localhost/auth/register -H "Host: $INSTANCE_DOMAIN" \
    -H 'Content-Type: application/json' -H 'Accept: application/json' \
    -d '{"redirect_uris":["twakedrive://"],"client_name":"Twake Drive Mobile","software_id":"twake-drive-mobile","client_kind":"mobile","client_uri":"https://twake.app"}')" || return 1
  id="$(node -p 'JSON.parse(process.argv[1]).client_id' "$client")"
  access="$(docker exec "$STACK_CONTAINER" cozy-stack instances token-oauth "$INSTANCE_DOMAIN" "$id" '*' | tr -d '\r\n')"
  refresh="$(docker exec "$STACK_CONTAINER" cozy-stack instances refresh-token-oauth "$INSTANCE_DOMAIN" "$id" '*' | tr -d '\r\n')"
  node -e '
    const [client, accessToken, refreshToken, uri] = process.argv.slice(1)
    const c = JSON.parse(client)
    const session = {
      uri,
      oauthOptions: {
        clientID: c.client_id, clientSecret: c.client_secret, clientName: c.client_name,
        softwareID: c.software_id, redirectURI: c.redirect_uris[0], clientKind: c.client_kind,
        clientURI: c.client_uri, scopes: ["*"], registrationAccessToken: c.registration_access_token
      },
      token: { accessToken, refreshToken, tokenType: "bearer", scope: "*" }
    }
    process.stdout.write(Buffer.from(JSON.stringify(session)).toString("base64url"))
  ' "$client" "$access" "$refresh" "http://$INSTANCE_DOMAIN"
}

tags_of() {
  sed -n '/^---/q; /^tags:/,/^[^ ]/p' "$1" | sed -n 's/^ *- *//p'
}

run() {
  local name="$1" sessions=() i restores
  shift
  # E2E_SESSION_1…n, one per restoreSession the flow runs.
  restores="$(grep -c 'restoreSession.yaml' "${@: -1}" 2>/dev/null)"
  for ((i = 1; i <= ${restores:-0}; i++)); do
    sessions+=(--env "E2E_SESSION_$i=$(session)")
  done
  # A frozen flow prints nothing until the job timeout, so each one has a
  # deadline. `timeout` signals its whole process group: maestro's JVM goes too.
  # shellcheck disable=SC2086
  ${TIMEOUT_BIN:+"$TIMEOUT_BIN" --kill-after=30 "$FLOW_TIMEOUT"} "$ROOT/e2e/scripts/maestro.sh" "${DEVICE_ARGS[@]}" test ${MAESTRO_ENV:-} \
    --env INSTANCE_URL="http://$INSTANCE_DOMAIN" \
    --env INSTANCE_PASSPHRASE="$INSTANCE_PASSPHRASE" \
    --env STACK_URL="http://localhost" \
    --env STACK_HOST="$INSTANCE_DOMAIN" \
    --env STACK_TOKEN="$(token)" \
    ${sessions[@]+"${sessions[@]}"} \
    --format junit --output "$REPORTS/$name.xml" \
    "$@"
}

# Only a timeout is retried (once): a failed assertion is a real failure.
# Exit codes are 124 (TERM) and 137 (KILL after the grace period).
is_timeout() { [ "$1" -eq 124 ] || [ "$1" -eq 137 ]; }

xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g'
}

# A killed maestro writes no report. The first timeout is a <skipped> testcase
# (visible, but a pass on retry stays green); the second is a <failure>.
record_timeout() {
  local file="$1" element="$4" name label limit
  name="$(xml_escape "$2")"
  label="$(xml_escape "$3")"
  limit="$(xml_escape "$FLOW_TIMEOUT")"
  cat >"$REPORTS/$file.xml" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<testsuites><testsuite name="Test Suite" tests="1"><testcase id="$label" name="$label" classname="$name"><$element message="timed out after $limit"/></testcase></testsuite></testsuites>
EOF
}

# Killing maestro leaves its driver (dev.mobile.maestro.test) and the adb
# forwards on the device; the next maestro dies in ~150 ms with "Device server
# died", and so does the flow after it. Stop both packages, drop the forwards,
# and wait (bounded) until no process is left and the device answers.
reset_maestro_driver() {
  [ "$PLATFORM" = android ] || return 0
  local adb=(adb ${MAESTRO_DEVICE:+-s "$MAESTRO_DEVICE"})
  "${adb[@]}" forward --remove-all >/dev/null 2>&1
  "${adb[@]}" shell am force-stop dev.mobile.maestro.test >/dev/null 2>&1
  "${adb[@]}" shell am force-stop dev.mobile.maestro >/dev/null 2>&1
  "${adb[@]}" shell cmd connectivity airplane-mode disable >/dev/null 2>&1
  local deadline=$((SECONDS + 30))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if [ -z "$("${adb[@]}" shell pidof dev.mobile.maestro dev.mobile.maestro.test 2>/dev/null | tr -d '\r')" ] &&
      "${adb[@]}" shell getprop sys.boot_completed 2>/dev/null | grep -q 1; then
      return 0
    fi
    sleep 1
  done
  echo "::warning::maestro's driver is still running after 30s"
}

sign_back_in() {
  [ "$PLATFORM" = android ] || return 0
  local rc=0
  run "$1.sign-back-in" "$ROOT/e2e/maestro/subflows/signBackIn.yaml" || rc=$?
  rm -f "$REPORTS/$1.sign-back-in.xml"
  is_timeout "$rc" && reset_maestro_driver
  [ "$rc" -eq 0 ] || echo "::warning::the app could not be signed back in after $1"
}

PASSED=()
FAILED=()
RETRIED=()
HUNG=()

# The Maestro report alone does not tell a lost tap from an intent the app
# never handled: keep the resumed activity and the system log of a failure.
record_failure() {
  FAILED+=("$1")
  [ "$PLATFORM" = android ] || return 0
  local adb=(adb ${MAESTRO_DEVICE:+-s "$MAESTRO_DEVICE"})
  {
    "${adb[@]}" shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity'
    # Maestro's own lines fill 3000 lines in about 15 s.
    "${adb[@]}" logcat -d -t 3000 Maestro:S
  } >"$REPORTS/$1.android.log" 2>&1
}

# Records the flow as passed, retried (passed on retry), failed or hung (timed out twice).
settle() {
  local name="$1" rc=0
  run "$@" || rc=$?
  if ! is_timeout "$rc"; then
    if [ "$rc" -eq 0 ]; then PASSED+=("$name"); else
      record_failure "$name"
      sign_back_in "$name"
    fi
    return
  fi
  record_timeout "$name.attempt1" "$name" "$name (attempt 1, timed out)" skipped
  echo "[Retried] $name (timed out after $FLOW_TIMEOUT)"
  echo "::warning::$name timed out after $FLOW_TIMEOUT, retrying once"
  reset_maestro_driver
  rc=0
  run "$@" || rc=$?
  if [ "$rc" -eq 0 ]; then
    RETRIED+=("$name")
  elif is_timeout "$rc"; then
    record_timeout "$name" "$name" "$name (timed out twice)" failure
    echo "[Timed out twice] $name"
    reset_maestro_driver
    HUNG+=("$name")
    sign_back_in "$name"
  else
    record_failure "$name"
    sign_back_in "$name"
  fi
}

if [ "$#" -eq 0 ]; then
  set -- "$FLOWS_DIR/in-app"
  [ "$PLATFORM" = android ] && set -- "$@" "$FLOWS_DIR/android"
fi
FLOWS=()
for target in "$@"; do
  while IFS= read -r flow; do
    if tags_of "$flow" | grep -qxE "$SKIPPED_TAGS"; then continue; fi
    FLOWS+=("$flow")
  done < <(if [ -d "$target" ]; then find "$target" -name '*.yaml' | sort; else echo "$target"; fi)
done

if [ "$PLATFORM" = android ]; then
  adb shell mkdir -p /sdcard/Download
  adb push "$ROOT/e2e/fixtures/sample.jpg" /sdcard/Download/e2e-share.jpg >/dev/null
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE \
    -d file:///sdcard/Download/e2e-share.jpg >/dev/null
fi

echo "::group::00-welcome"
settle 00-welcome "$FLOWS_DIR/00-welcome.yaml"
echo "::endgroup::"

echo "::group::Setup: sign in"
if ! run 00-login-instance "$FLOWS_DIR/00-login-instance.yaml"; then
  echo "::endgroup::"
  echo "::error::Setup failed: no flow can run without a session."
  exit 1
fi
echo "::endgroup::"

# A share whose content URI has no readable row used to kill the running app
# (CursorIndexOutOfBoundsException in expo-share-intent). Maestro cannot send an
# intent, so it is checked here, with the app signed in and running.
if [ "$PLATFORM" = android ]; then
  echo "::group::unreadable-share"
  PKG=com.linagora.twakedrive
  MEDIA_ID="$(adb shell content query --uri content://media/external/images/media \
    --projection _id:_data --where "_data='/storage/emulated/0/Download/e2e-share.jpg'" |
    sed -n 's/.*_id=\([0-9]*\).*/\1/p' | head -1)"
  adb shell am start -n "$PKG/.MainActivity" >/dev/null
  sleep 3
  PID_BEFORE="$(adb shell pidof "$PKG" | tr -d '\r')"
  adb logcat -c
  adb shell "am start -a android.intent.action.SEND -t image/jpeg --eu android.intent.extra.STREAM content://media/external/images/media/$((${MEDIA_ID:-0} + 100000)) --grant-read-uri-permission -n $PKG/.MainActivity" >/dev/null 2>&1
  sleep 5
  if [ -n "$PID_BEFORE" ] && [ "$(adb shell pidof "$PKG" | tr -d '\r')" = "$PID_BEFORE" ] &&
    ! adb logcat -d | grep -q "FATAL EXCEPTION"; then
    echo "[Passed] unreadable-share"
    PASSED+=("unreadable-share")
  else
    echo "[Failed] unreadable-share (the app died on a share it cannot read)"
    FAILED+=("unreadable-share")
  fi
  echo "::endgroup::"
fi

echo "Order seed: $SEED (E2E_SEED=$SEED replays this order)"
ORDERED=()
while IFS= read -r flow; do ORDERED+=("$flow"); done < <(
  printf '%s\n' "${FLOWS[@]}" | awk -v seed="$SEED" 'BEGIN { srand(seed) } { print rand() "\t" $0 }' |
    sort -k1,1 | cut -f2-
)

for flow in "${ORDERED[@]}"; do
  name="$(basename "$flow" .yaml)"
  echo "::group::$name"
  [ "$PLATFORM" = android ] && adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1
  settle "$name" "$flow"
  echo "::endgroup::"
done

{
  echo "### E2E $PLATFORM: $((${#PASSED[@]} + ${#RETRIED[@]})) passed (${#RETRIED[@]} on retry), $((${#FAILED[@]} + ${#HUNG[@]})) failed"
  echo
  echo "Order seed \`$SEED\`."
  echo
  echo "| Flow | Result |"
  echo "|---|---|"
  for name in ${PASSED[@]+"${PASSED[@]}"}; do echo "| $name | ✅ |"; done
  for name in ${RETRIED[@]+"${RETRIED[@]}"}; do echo "| $name | 🔁 passed on retry (timed out after $FLOW_TIMEOUT) |"; done
  for name in ${FAILED[@]+"${FAILED[@]}"}; do echo "| $name | ❌ |"; done
  for name in ${HUNG[@]+"${HUNG[@]}"}; do echo "| $name | ❌ timed out twice (after $FLOW_TIMEOUT) |"; done
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"

[ "$((${#FAILED[@]} + ${#HUNG[@]}))" -eq 0 ]
