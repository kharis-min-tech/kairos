#!/usr/bin/env bash
# Is this machine ready to run the mobile app on a simulator or emulator?
#
# Written during the 2026-12 RBAC audit, where the persona walkthrough had to be
# verified by render tests because the machine had neither an iOS simulator nor
# an Android emulator. Run it to see what is missing, in the order it unblocks.
#
#   bash scripts/check-mobile-sim.sh          # both platforms
#   bash scripts/check-mobile-sim.sh ios
#   bash scripts/check-mobile-sim.sh android
#
# Everything here is a prerequisite of `expo run:ios` / `expo run:android`.

set -uo pipefail
WANT="${1:-both}"
ok=0; miss=0
say()  { printf '  %-32s %s\n' "$1" "$2"; }
pass() { say "$1" "OK — $2"; ok=$((ok+1)); }
fail() { say "$1" "MISSING — $2"; miss=$((miss+1)); }

# ── The one check that must come first ────────────────────────────────────
#
# Installing Xcode leaves its licence unaccepted, and on macOS that does NOT
# fail quietly in a corner: /usr/bin/git, /usr/bin/clang and anything else
# shimmed through xcrun all refuse to run, which takes Homebrew and CocoaPods
# with them. So a fresh Xcode install can look like "git is broken" and
# "brew is broken" and "the Android tools won't install", all from one cause.
#
# It is checked up front, and loudly, because every other failure below is
# downstream of it.
# Capture first, then test. Piping into `grep -q` under `set -o pipefail`
# returns git's OWN non-zero status rather than grep's, so the condition reads
# false precisely when the pattern matched — which is how this check silently
# passed on a machine where git was refusing to run at all.
licence_blocked() {
  local out
  out=$(/usr/bin/git --version 2>&1 || true)
  case "$out" in
    *'not agreed to the Xcode license'*) return 0 ;;
    *) return 1 ;;
  esac
}

echo
if licence_blocked; then
  cat <<'MSG'
╭──────────────────────────────────────────────────────────────────────╮
│  The Xcode licence has not been accepted.                            │
│                                                                      │
│  This blocks git, Homebrew, CocoaPods and the Android tooling —       │
│  everything below will read as broken until it is resolved. One       │
│  command, and it needs your password:                                │
│                                                                      │
│      sudo xcodebuild -license accept                                  │
│                                                                      │
│  Then re-run this script.                                            │
╰──────────────────────────────────────────────────────────────────────╯
MSG
  echo
  exit 1
fi

# ── iOS ───────────────────────────────────────────────────────────────────
check_ios() {
  echo "iOS simulator"
  echo "─────────────"

  if [ -d /Applications/Xcode.app ]; then
    pass "Xcode.app" "$(defaults read /Applications/Xcode.app/Contents/Info CFBundleShortVersionString 2>/dev/null || echo installed)"
  else
    fail "Xcode.app" "install from the App Store (~17GB)"
  fi

  local dev; dev=$(xcode-select -p 2>/dev/null || echo none)
  case "$dev" in
    *Xcode.app*) pass "active developer dir" "$dev" ;;
    *)           fail "active developer dir" "sudo xcode-select -s /Applications/Xcode.app/Contents/Developer  (now: $dev)" ;;
  esac

  if xcrun simctl help >/dev/null 2>&1; then
    pass "simctl" "available"
  else
    fail "simctl" "needs a working Xcode + accepted licence"
  fi

  # Xcode 16+ ships with NO simulator runtime. Xcode installs cleanly and there
  # is still nothing to boot, which is the step people miss.
  local runtimes; runtimes=$(xcrun simctl list runtimes 2>/dev/null | grep -ci "iOS .* - com.apple" || true)
  if [ "${runtimes:-0}" -gt 0 ]; then
    pass "iOS runtime" "$runtimes installed"
  else
    fail "iOS runtime" "xcodebuild -downloadPlatform iOS   (~7GB, separate from Xcode)"
  fi

  local devices booted
  devices=$(xcrun simctl list devices available 2>/dev/null | grep -c "iPhone" || true)
  if [ "${devices:-0}" -gt 0 ]; then
    booted=$(xcrun simctl list devices booted 2>/dev/null | grep -c "Booted" || true)
    pass "iPhone devices" "$devices available, ${booted:-0} booted"
  else
    fail "iPhone devices" "appear once a runtime is installed"
  fi

  if pod --version >/dev/null 2>&1; then
    pass "CocoaPods" "$(pod --version 2>/dev/null)"
  else
    fail "CocoaPods" "brew install cocoapods"
  fi

  if [ -d apps/mobile/ios ]; then
    pass "apps/mobile/ios" "prebuilt"
  else
    fail "apps/mobile/ios" "cd apps/mobile && npx expo prebuild --platform ios"
  fi
  echo
}

# ── Android ───────────────────────────────────────────────────────────────
check_android() {
  echo "Android emulator"
  echo "────────────────"

  # React Native's Gradle plugin wants JDK 17. The /usr/bin/java stub is not a
  # JDK — it only exists to tell you to install one, and reports itself as
  # absent rather than as broken.
  # /usr/bin/java is a stub that exists only to tell you to install a JDK, so
  # "is java on PATH" answers the wrong question: it reports missing on a
  # machine where the JDK is installed but JAVA_HOME is not exported, and the
  # Gradle build works fine there. Look where Homebrew actually puts it.
  local jdk_home=""
  if command -v brew >/dev/null 2>&1; then
    local p17; p17=$(brew --prefix openjdk@17 2>/dev/null)
    [ -n "$p17" ] && [ -x "$p17/libexec/openjdk.jdk/Contents/Home/bin/java" ] \
      && jdk_home="$p17/libexec/openjdk.jdk/Contents/Home"
  fi
  [ -z "$jdk_home" ] && [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ] && jdk_home="$JAVA_HOME"

  if [ -n "$jdk_home" ]; then
    pass "JDK 17" "$("$jdk_home/bin/java" -version 2>&1 | head -1 | tr -d '\n')"
    if [ "${JAVA_HOME:-}" != "$jdk_home" ]; then
      say "" "   export JAVA_HOME=\"$jdk_home\"   (Gradle needs it)"
    fi
  elif java -version >/dev/null 2>&1; then
    pass "JDK" "$(java -version 2>&1 | head -1 | tr -d '\n')"
  else
    fail "JDK 17" "brew install openjdk@17   (no sudo; then export JAVA_HOME)"
  fi

  # Where the SDK actually is, in preference order. The Homebrew cask puts it
  # under the brew prefix, NOT in ~/Library/Android/sdk — assuming the Android
  # Studio location made this script report "SDK missing" on a machine that had
  # just built and installed an APK, which is worse than not checking at all.
  local sdk=""
  for cand in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" \
              "$(command -v brew >/dev/null 2>&1 && echo "$(brew --prefix)/share/android-commandlinetools")" \
              "$HOME/Library/Android/sdk"; do
    [ -n "$cand" ] && [ -d "$cand" ] && { sdk="$cand"; break; }
  done
  sdk="${sdk:-$HOME/Library/Android/sdk}"
  if [ -d "$sdk" ]; then
    pass "Android SDK" "$sdk"
  else
    fail "Android SDK" "bash scripts/setup-android-sim.sh   (unattended, ~4GB)"
  fi

  if [ -x "$sdk/cmdline-tools/latest/bin/sdkmanager" ] || command -v sdkmanager >/dev/null 2>&1; then
    pass "sdkmanager" "available"
  else
    fail "sdkmanager" "brew install --cask android-commandlinetools"
  fi

  if [ -x "$sdk/platform-tools/adb" ] || command -v adb >/dev/null 2>&1; then
    pass "platform-tools (adb)" "available"
  else
    fail "platform-tools (adb)" "sdkmanager 'platform-tools'"
  fi

  if [ -d "$sdk/emulator" ]; then
    pass "emulator binary" "installed"
  else
    fail "emulator binary" "sdkmanager 'emulator'"
  fi

  local images; images=$(ls -d "$sdk"/system-images/*/*/* 2>/dev/null | wc -l | tr -d ' ')
  if [ "${images:-0}" -gt 0 ]; then
    pass "system images" "$images installed"
  else
    fail "system images" "sdkmanager 'system-images;android-35;google_apis;arm64-v8a'"
  fi

  # Counted from the AVD directory alone. The previous version combined an
  # `avdmanager | grep -c` with an `ls | wc -l` fallback under `||`, which
  # could yield two lines ("0\n19") and made `[ -gt ]` abort with
  # "integer expression expected".
  local avds
  avds=$(find "$HOME/.android/avd" -maxdepth 1 -name '*.avd' 2>/dev/null | wc -l | tr -d ' ')
  if [ "${avds:-0}" -gt 0 ]; then
    pass "AVDs" "${avds} defined"
  else
    fail "AVDs" "avdmanager create avd -n kairos -k 'system-images;android-35;google_apis;arm64-v8a'"
  fi

  if [ -d apps/mobile/android ]; then
    pass "apps/mobile/android" "prebuilt"
  else
    fail "apps/mobile/android" "cd apps/mobile && npx expo prebuild --platform android"
  fi
  echo
}

# ── Shared ────────────────────────────────────────────────────────────────
check_backend() {
  echo "Backend the app talks to"
  echo "────────────────────────"
  # Not needed to BUILD, but without it every screen is an empty state, which
  # reads as an RBAC finding when it is nothing of the kind.
  if curl -s --max-time 2 http://localhost:3001/health 2>/dev/null | grep -q '"ok"'; then
    pass "API on :3001" "up"
  else
    say "API on :3001" "not running — start postgres, npx turbo db:fresh, then cd apps/api && npm run dev"
  fi
  echo
}

case "$WANT" in
  ios)     check_ios ;;
  android) check_android ;;
  *)       check_ios; check_android ;;
esac
check_backend

if [ "$miss" -eq 0 ]; then
  echo "Ready."
  echo "  iOS:      cd apps/mobile && npx expo run:ios"
  echo "  Android:  cd apps/mobile && npx expo run:android"
  echo "  Personas: npm run e2e:personas -- --env PERSONA=plain \\"
  echo "              --env EMAIL=alex.johnson@kairos.local --env PASSWORD='Password1!'"
else
  echo "$miss prerequisite(s) missing, $ok ready. Work top to bottom — each unblocks the next."
fi
echo
exit 0
