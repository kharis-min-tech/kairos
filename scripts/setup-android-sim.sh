#!/usr/bin/env bash
# Set up an Android emulator for the Kairos mobile app, start to finish.
#
# Unattended by design: no Apple ID, no App Store, and no sudo — every piece
# installs into Homebrew's prefix or the user's home. That is the whole appeal
# of the Android path next to the iOS one, and the reason it is worth having
# both: this script can be run by an agent, the iOS side cannot.
#
#   bash scripts/setup-android-sim.sh            # install, create AVD, stop
#   bash scripts/setup-android-sim.sh --boot      # also boot it headless
#
# Downloads roughly 4GB. Idempotent — safe to re-run; each step checks first.
#
# When it finishes, add the exports it prints to your shell profile, then:
#   cd apps/mobile && npx expo run:android

set -euo pipefail
BOOT=0
[ "${1:-}" = "--boot" ] && BOOT=1

# API 35 and arm64-v8a: current enough for React Native's Gradle plugin, and
# arm64 so the emulator runs natively on Apple silicon rather than emulating
# x86, which is the difference between usable and unusable.
API_LEVEL=35
IMAGE="system-images;android-${API_LEVEL};google_apis;arm64-v8a"
AVD_NAME="kairos"
JDK_FORMULA="openjdk@17"

step() { printf '\n── %s\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

export PATH="/opt/homebrew/bin:$PATH"

# ── 0. The thing that masquerades as every other failure ──────────────────
# Captured, not piped: under `set -o pipefail` a pipe into `grep -q` returns
# git's own failure instead of grep's success, so the test reads false exactly
# when the pattern matched.
GIT_PROBE=$(/usr/bin/git --version 2>&1 || true)
if [[ "$GIT_PROBE" == *'not agreed to the Xcode license'* ]]; then
  cat <<'MSG'
The Xcode licence has not been accepted, which disables git, Homebrew and
CocoaPods — so nothing below can install. Run this first, then re-run me:

    sudo xcodebuild -license accept
MSG
  exit 1
fi

have brew || { echo "Homebrew required: https://brew.sh"; exit 1; }

# ── 1. JDK 17 ─────────────────────────────────────────────────────────────
#
# The `openjdk@17` FORMULA, not the `temurin` cask: the formula installs into
# Homebrew's prefix with no sudo, where the cask writes to
# /Library/Java/JavaVirtualMachines and asks for a password.
step "JDK 17"
if java -version >/dev/null 2>&1 && java -version 2>&1 | grep -q '"17'; then
  echo "   already: $(java -version 2>&1 | head -1)"
else
  brew list --formula "$JDK_FORMULA" >/dev/null 2>&1 || brew install "$JDK_FORMULA"
fi
JAVA_PREFIX="$(brew --prefix "$JDK_FORMULA" 2>/dev/null || true)"
if [ -n "$JAVA_PREFIX" ] && [ -d "$JAVA_PREFIX/libexec/openjdk.jdk/Contents/Home" ]; then
  export JAVA_HOME="$JAVA_PREFIX/libexec/openjdk.jdk/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
fi
echo "   JAVA_HOME=${JAVA_HOME:-<unset>}"

# ── 2. Command line tools ─────────────────────────────────────────────────
step "Android command line tools"
if brew list --cask android-commandlinetools >/dev/null 2>&1; then
  echo "   already installed"
else
  brew install --cask android-commandlinetools
fi

CLT_PREFIX="$(brew --prefix)/share/android-commandlinetools"
export ANDROID_HOME="${ANDROID_HOME:-$CLT_PREFIX}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
SDKMANAGER="$(command -v sdkmanager || echo "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager")"
AVDMANAGER="$(command -v avdmanager || echo "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager")"
[ -x "$SDKMANAGER" ] || { echo "sdkmanager not found under $ANDROID_HOME"; exit 1; }
echo "   ANDROID_HOME=$ANDROID_HOME"

# ── 3. Licences ───────────────────────────────────────────────────────────
#
# Google's SDK licences, which are not the Xcode licence and need no sudo —
# just a lot of y's. Piping `yes` is the documented way to accept them
# non-interactively.
step "SDK licences"
yes 2>/dev/null | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
echo "   accepted"

# ── 4. Packages ───────────────────────────────────────────────────────────
step "SDK packages (this is the ~4GB)"
"$SDKMANAGER" --install \
  "platform-tools" \
  "emulator" \
  "platforms;android-${API_LEVEL}" \
  "build-tools;${API_LEVEL}.0.0" \
  "$IMAGE"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

# ── 5. The virtual device ─────────────────────────────────────────────────
step "AVD '$AVD_NAME'"
if "$AVDMANAGER" list avd 2>/dev/null | grep -q "Name: ${AVD_NAME}$"; then
  echo "   already exists"
else
  echo no | "$AVDMANAGER" create avd \
    --name "$AVD_NAME" \
    --package "$IMAGE" \
    --device "pixel_7" \
    --force
  echo "   created"
fi

# ── 6. The native project ─────────────────────────────────────────────────
#
# Gitignored and regenerated, so its absence on a fresh clone is normal.
step "apps/mobile/android"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -d "$REPO_ROOT/apps/mobile/android" ]; then
  echo "   already prebuilt"
else
  (cd "$REPO_ROOT/apps/mobile" && npx expo prebuild --platform android --no-install)
fi

# ── 7. Boot, optionally ───────────────────────────────────────────────────
if [ "$BOOT" = "1" ]; then
  step "Booting '$AVD_NAME' headless"
  if adb devices 2>/dev/null | grep -q emulator; then
    echo "   an emulator is already running"
  else
    # -no-window so this works over SSH and in CI; drop it to watch.
    nohup emulator -avd "$AVD_NAME" -no-window -no-audio -no-snapshot \
      > /tmp/kairos-emulator.log 2>&1 &
    echo "   waiting for boot (up to 3 minutes)…"
    adb wait-for-device
    for _ in $(seq 1 90); do
      [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
      sleep 2
    done
    echo "   booted: $(adb devices | grep emulator | head -1)"
  fi
  # The emulator reaches the host's API through 10.0.2.2, not localhost —
  # localhost inside the emulator is the emulator. A reverse port forward keeps
  # EXPO_PUBLIC_API_URL=http://localhost:3001 working unchanged, so the app
  # needs no Android-specific config.
  adb reverse tcp:3001 tcp:3001 >/dev/null 2>&1 && echo "   adb reverse :3001 → host" || true
  adb reverse tcp:8081 tcp:8081 >/dev/null 2>&1 && echo "   adb reverse :8081 → Metro" || true
fi

cat <<EOF

── Done. Add these to your shell profile ────────────────────────────────
export JAVA_HOME="${JAVA_HOME:-}"
export ANDROID_HOME="$ANDROID_HOME"
export PATH="\$ANDROID_HOME/platform-tools:\$ANDROID_HOME/emulator:\$JAVA_HOME/bin:\$PATH"

Then:
  cd apps/mobile && npx expo run:android

If the app cannot reach the API, re-run the port forward — it does not
survive an emulator restart:
  adb reverse tcp:3001 tcp:3001
EOF
