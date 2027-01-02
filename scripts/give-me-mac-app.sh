#!/usr/bin/env bash
# Builds the Feeder Mac app (web/mac) from the latest Mac-relevant commit on origin/master and
# publishes it on GitHub Releases, where the installed app finds it (Settings > Version) and
# updates itself in the background. Run it on a Mac (Apple silicon).
#
#   scripts/give-me-mac-app.sh             reuse a published build if one exists, else build + publish
#   scripts/give-me-mac-app.sh --build     always build and publish
#   scripts/give-me-mac-app.sh --install   also copy the build to ~/Applications/Feeder.app
#                                          (quit Feeder first)
#
# Release: tag mac-<sha>, asset Feeder-mac-arm64-<sha>.zip, title "Feeder <yy.mm.dd[.N]> · <sha> · Mac".
# Never marked Latest: the phone app takes its APK from /releases/latest. Also uploads latest-mac.json
# to the fixed mac-latest release, which the app reads first (no GitHub API rate limit).
# Builds in its own worktree (MAC_BUILD_DIR, default .worktrees/mac-build inside this checkout), so the checkout you run
# it from is untouched. Needs: gh with write access to ashishpatel1323/Feeder, Node 22+.
set -euo pipefail

REPO=ashishpatel1323/Feeder
FORCE_BUILD=false
INSTALL=false
for arg in "$@"; do
  case "$arg" in
    --build) FORCE_BUILD=true ;;
    --install) INSTALL=true ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

[ "$(uname -s)" = Darwin ] || { echo "The Mac app builds on macOS only." >&2; exit 1; }

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
git fetch -q origin master

# The Mac app is web/ (app, server, mac shell, MCP server); other merges don't change it
SHA=$(git log -1 --first-parent --format=%H origin/master -- web)
SHORT=${SHA::8}
TAG="mac-$SHORT"
NAME="Feeder-mac-arm64-$SHORT.zip"
echo "master Mac app commit: $SHORT $(git log -1 --format=%s "$SHA")" >&2

if ! $FORCE_BUILD && ! $INSTALL; then
  url=$(gh api "repos/$REPO/releases/tags/$TAG" --jq ".assets[] | select(.name == \"$NAME\") | .browser_download_url" 2>/dev/null || true)
  if [ -n "$url" ]; then
    echo "$url"
    exit 0
  fi
  echo "No published Mac build for $SHORT yet; building." >&2
fi

if $INSTALL && pgrep -xq Feeder; then
  echo "Feeder is running. Quit it first, then run this again." >&2
  exit 1
fi

BUILD_DIR=${MAC_BUILD_DIR:-"$ROOT/.worktrees/mac-build"}
if [ -d "$BUILD_DIR/.git" ] || [ -f "$BUILD_DIR/.git" ]; then
  git -C "$BUILD_DIR" checkout -q --detach --force "$SHA"
  git -C "$BUILD_DIR" clean -qfdx -e node_modules
else
  git worktree add -q --detach "$BUILD_DIR" "$SHA"
fi

# Settings > Version reads the version and release notes from git history
if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
  git fetch -q --unshallow origin
fi

cd "$BUILD_DIR/web"
# The CUDA binaries onnxruntime downloads aren't needed (and the download 404s)
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci --no-audit --no-fund >&2
cd mac
npm ci --no-audit --no-fund >&2
npm run build >&2

APP=release/mac-arm64/Feeder.app
codesign --force --deep -s - "$APP" >&2
VERSION=$(node -p "require('./web/version.json').version")
mkdir -p dist
rm -f dist/*.zip dist/latest-mac.json
ditto -c -k --sequesterRsrc --keepParent "$APP" "dist/$NAME"
ls -lh "dist/$NAME" >&2

NOTES="Feeder for Mac (Apple silicon), built by scripts/give-me-mac-app.sh from $SHA on master. \
The installed app updates itself from here (Settings > Version). First install: unzip, move Feeder.app \
to ~/Applications, then right-click > Open once (the app isn't notarized)."
if gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  gh release upload "$TAG" "dist/$NAME" -R "$REPO" --clobber >&2
else
  gh release create "$TAG" "dist/$NAME" -R "$REPO" --target "$SHA" --latest=false \
    --title "Feeder $VERSION · $SHORT · Mac" --notes "$NOTES" >&2
fi

# A pointer the app reads without GitHub's API (and its 60-an-hour limit): latest-mac.json on mac-latest
cat > dist/latest-mac.json <<JSON
{"version":"$VERSION","sha":"$SHORT","url":"https://github.com/$REPO/releases/download/$TAG/$NAME","size":$(stat -f%z "dist/$NAME"),"sha256":"$(shasum -a 256 "dist/$NAME" | cut -d' ' -f1)"}
JSON
if ! gh release view mac-latest -R "$REPO" >/dev/null 2>&1; then
  gh release create mac-latest -R "$REPO" --target "$SHA" --latest=false \
    --title "Feeder for Mac · update pointer" \
    --notes "latest-mac.json points the Mac app at its newest build (the mac-<sha> releases). Kept up to date by scripts/give-me-mac-app.sh." >&2
fi
gh release upload mac-latest dist/latest-mac.json -R "$REPO" --clobber >&2

if $INSTALL; then
  mkdir -p "$HOME/Applications"
  rm -rf "$HOME/Applications/Feeder.app"
  ditto "$APP" "$HOME/Applications/Feeder.app"
  echo "Installed $VERSION in ~/Applications/Feeder.app" >&2
fi
echo "https://github.com/$REPO/releases/download/$TAG/$NAME"
