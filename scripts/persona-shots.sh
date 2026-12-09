#!/usr/bin/env bash
# Walk the mobile app's navigation once per persona, on a real device, and
# keep a screenshot of each.
#
# The RBAC audit of 2026-12 verified the nav gates with render tests — 38
# assertions across every role in the catalog, all passing — and then the first
# look at an emulator found a plain member staring at a "Services 3" heading
# that expanded to nothing. The tests asked whether each ROW was visible and
# never whether the HEADING was. This script exists so that "what does this
# persona actually see" is a question somebody can answer by looking, for every
# role, in one command.
#
#   bash scripts/persona-shots.sh                 # every persona
#   bash scripts/persona-shots.sh plain safeguardingLead
#
# Needs: a booted emulator with the app installed, Metro, the API on :3001
# with a seeded database, and Maestro. `scripts/check-mobile-sim.sh` reports
# on the first three.
#
# Output: scripts/.out/personas/<persona>-*.png and a summary table.

set -uo pipefail

export JAVA_HOME="${JAVA_HOME:-$(brew --prefix openjdk@17 2>/dev/null)/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$(brew --prefix 2>/dev/null)/share/android-commandlinetools}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:/opt/homebrew/bin:$HOME/.maestro/bin:$PATH"

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE="$REPO/apps/mobile"
OUT="$REPO/scripts/.out/personas"
API="${API_URL:-http://localhost:3001}"
PASSWORD='Password1!'
APP_ID=com.kharis.kairos

# ── The personas ──────────────────────────────────────────────────────────
#
# Taken from `npx turbo db:fresh`, chosen because each holds exactly ONE
# functional role. The seed also has realistic multi-role accounts
# (sarah.williams carries four), which are better for "does the app work" and
# useless for "which gate let this row through".
#
# `plain` is the important one: every finding in the audit was about something
# a person with no grants could reach, or something a grant holder was offered
# and could not use.
PERSONAS=(
  "plain:alex.johnson@kairos.local:no grants at all"
  "fellowshipLeader:ama.boateng@kairos.local:FellowshipLeader"
  "departmentLead:elijah.owoyele@kairos.local:DepartmentLeader"
  "safeguardingLead:deborah.fashina@kairos.local:SafeguardingLead"
  "safeguardingHead:tobi.balogun@kairos.local:SafeguardingHead (church)"
  "membershipAdmin:fatima.kamara@kairos.local:MembershipAdmin (church)"
  "membershipChampion:chidera.nnamani@kairos.local:MembershipChampion"
  "newBelieversMentor:mohamed.bangura@kairos.local:NewBelieversMentor"
  "giftAidAdmin:amina.bello@kairos.local:GiftAidAdmin (church)"
  "branchAdmin:grace.mensah@kairos.local:BranchAdmin"
  "admin:admin@kairos.local:systemRole=admin"
)

# ── Consent ───────────────────────────────────────────────────────────────
#
# A member who owes a policy acceptance is bounced to /accept-policies and the
# API 403s everything with CONSENT_REQUIRED, so without this every persona
# would look identically broken for a reason that has nothing to do with RBAC.
# Accepted over the API rather than through the UI: the consent screen is not
# what is under test here.
accept_consents() {
  local email="$1"
  python3 - "$API" "$email" "$PASSWORD" <<'PY'
import json, sys, urllib.request, urllib.error
api, email, password = sys.argv[1], sys.argv[2], sys.argv[3]

def req(method, path, token=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(api + path, data=data, method=method)
    r.add_header('Content-Type', 'application/json')
    if token:
        r.add_header('Authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            return resp.status, json.loads(resp.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b'{}')
        except Exception:
            return e.code, {}

_, body = req('POST', '/api/auth/login', body={'email': email, 'password': password})
token = (body.get('data') or {}).get('tokens', {}).get('accessToken')
if not token:
    print('LOGIN_FAILED', json.dumps(body)[:160]); raise SystemExit(1)

_, c = req('GET', '/api/me/consent', token)
pending = [s['consentType'] for s in (c.get('data') or {}).get('statuses', []) if s.get('needsAccept')]
for t in pending:
    req('POST', '/api/me/consent', token, {'consentType': t, 'granted': True})

import base64
p = token.split('.')[1]; p += '=' * (-len(p) % 4)
claims = json.loads(base64.urlsafe_b64decode(p))
grants = [f"{g['role']}@{g['scope']['kind']}" for g in claims.get('grants', [])]
print('OK', claims.get('systemRole'), '|', ', '.join(grants) or 'no grants', '| consents cleared:', len(pending))
PY
}

# ── Run ───────────────────────────────────────────────────────────────────
mkdir -p "$OUT"
wanted=("$@")
summary=()

for entry in "${PERSONAS[@]}"; do
  name="${entry%%:*}"; rest="${entry#*:}"
  email="${rest%%:*}"; label="${rest#*:}"

  if [ ${#wanted[@]} -gt 0 ]; then
    match=0
    for w in "${wanted[@]}"; do [ "$w" = "$name" ] && match=1; done
    [ "$match" = "0" ] && continue
  fi

  printf '\n── %-20s %s\n' "$name" "$label"
  info=$(accept_consents "$email")
  echo "   $info"
  case "$info" in LOGIN_FAILED*) summary+=("$name: LOGIN FAILED"); continue ;; esac

  maestro test "$MOBILE/.maestro/61-persona-shots.yaml" \
    --env PERSONA="$name" \
    --env EMAIL="$email" \
    --env PASSWORD="$PASSWORD" \
    > "$OUT/$name.log" 2>&1
  rc=$?

  # Capture with adb, not with Maestro.
  #
  # `takeScreenshot` reported COMPLETED and left no file anywhere on disk in
  # 2.13. adb is dependable, and the hierarchy dump is better evidence than a
  # picture: it lists every cluster heading and its count whether or not that
  # heading happens to be scrolled into frame — which is exactly what this
  # audit got wrong by eye the first time round.
  if [ "$rc" = "0" ]; then
    adb exec-out screencap -p > "$OUT/$name-more.png" 2>/dev/null
    adb shell uiautomator dump /sdcard/h.xml >/dev/null 2>&1
    adb shell cat /sdcard/h.xml 2>/dev/null > "$OUT/$name-hierarchy.xml"

    # Cluster headings carry a mixed-case accessibility label; the visible
    # text is uppercased by `textTransform`, so read the labels.
    sections=$(grep -oE 'content-desc="(For you|People|Groups|Services|Insights|Organisation|Settings|Help)"' \
      "$OUT/$name-hierarchy.xml" 2>/dev/null | sed 's/.*="//;s/"//' | paste -sd',' - | sed 's/,/, /g')
    echo "   sections: ${sections:-<none read>}"
    printf '%s\t%s\n' "$name" "$sections" >> "$OUT/summary.tsv"
  fi

  if [ "$rc" = "0" ]; then
    echo "   captured"
    summary+=("$name: ok")
  else
    echo "   FAILED (see $OUT/$name.log)"
    summary+=("$name: FAILED")
  fi
done

echo
echo "── Summary ──────────────────────────────────────────────"
for line in "${summary[@]}"; do echo "  $line"; done
echo
echo "Screenshots: $OUT"
