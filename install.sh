#!/bin/sh
# Rume one-line installer for macOS and Linux.
#
#   curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh | sh
#
# Options:
#   --tarball <path-or-url>  Install from another habiff-rume.tgz (default: latest GitHub Release)
#   --no-setup               Install the command only; do not start Rume or add agent configs
#   -h, --help               Show this help
set -eu

REPO_URL="https://github.com/Habiff/rume"
RUME_VERSION="0.4.0"
TARBALL_URL="$REPO_URL/releases/latest/download/habiff-rume.tgz"
RUME_HOME="${HABIFF_RUME_HOME:-$HOME/.habiff-rume}"
RUN_SETUP=1
INSTALLED_NODE_BIN=""

say() {
  printf '%s\n' "$*"
}

usage() {
  cat <<'EOF'
Rume installer for macOS and Linux

Usage:
  curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh | sh
  sh install.sh [--tarball <path-or-url>] [--no-setup]

What it does:
  1. Checks for Node.js 22.20 or newer. If missing, installs Node.js 24 into
     $HABIFF_RUME_HOME/node (default ~/.habiff-rume/node).
  2. Installs the habiff-rume npm package from the latest GitHub Release into
     $HABIFF_RUME_HOME/npm and links the command in $HABIFF_RUME_HOME/bin.
  3. Adds that bin folder and the Node.js folder (if installed) to PATH in your shell profile.
  4. Runs "habiff-rume setup --connect-agents" to create the desktop shortcut,
     start the room, and connect detected Claude Code, Codex, Gemini CLI, or
     Cursor configs. Start a new agent session after setup.

Environment:
  HABIFF_RUME_HOME        Rume data and install folder (default ~/.habiff-rume)
  HABIFF_RUME_TARBALL_URL Override the package URL
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --tarball)
      shift
      [ $# -gt 0 ] || { say "Option --tarball needs a value." >&2; exit 2; }
      TARBALL_URL="$1"
      ;;
    --tarball=*)
      TARBALL_URL="${1#*=}"
      ;;
    --no-setup)
      RUN_SETUP=0
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      say "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

if [ -n "${HABIFF_RUME_TARBALL_URL:-}" ]; then
  TARBALL_URL="$HABIFF_RUME_TARBALL_URL"
fi

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22 || (a===22 && b>=20) ? 0 : 1)' >/dev/null 2>&1
}

ensure_node() {
  if node_ok; then
    return 0
  fi
  say "Node.js 22.20 or newer is required. Installing Node.js 24 for Rume..."
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  arch="$(uname -m)"
  case "$os-$arch" in
    darwin-arm64) node_platform="darwin-arm64" ;;
    darwin-x86_64) node_platform="darwin-x64" ;;
    linux-x86_64) node_platform="linux-x64" ;;
    linux-aarch64|linux-arm64) node_platform="linux-arm64" ;;
    *)
      say "Automatic Node.js install is not supported on $os-$arch."
      say "Install Node.js 22.20 or newer from https://nodejs.org and run this script again."
      exit 1
      ;;
  esac
  command -v curl >/dev/null 2>&1 || { say "curl is required. Install curl and run this script again."; exit 1; }
  command -v tar >/dev/null 2>&1 || { say "tar is required. Install tar and run this script again."; exit 1; }
  sums="$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt)"
  file="$(printf '%s\n' "$sums" | grep -o "node-v[0-9][0-9.]*-$node_platform.tar.gz" | head -n 1 || true)"
  if [ -z "$file" ]; then
    say "Could not find a Node.js download for $node_platform."
    exit 1
  fi
  node_root="$RUME_HOME/node"
  mkdir -p "$node_root"
  archive="$node_root/node-download.tar.gz"
  say "Downloading $file ..."
  curl -fsSL "https://nodejs.org/dist/latest-v24.x/$file" -o "$archive"
  expected="$(printf '%s\n' "$sums" | awk -v file="$file" '$2 == file { print $1 }')"
  actual=""
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$archive" | awk '{ print $1 }')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$archive" | awk '{ print $1 }')"
  elif command -v openssl >/dev/null 2>&1; then
    actual="$(openssl dgst -sha256 "$archive" | awk '{ print $NF }')"
  fi
  if [ -n "$expected" ] && [ -n "$actual" ] && [ "$actual" != "$expected" ]; then
    say "Checksum verification failed for $file. The download may be incomplete or changed. Try again."
    rm -f "$archive"
    exit 1
  fi
  rm -rf "$node_root/extract" "$node_root/current"
  mkdir -p "$node_root/extract"
  tar -xzf "$archive" -C "$node_root/extract"
  folder="$(basename "$file" .tar.gz)"
  mv "$node_root/extract/$folder" "$node_root/current"
  rm -rf "$node_root/extract" "$archive"
  INSTALLED_NODE_BIN="$node_root/current/bin"
  PATH="$node_root/current/bin:$PATH"
  export PATH
  if ! node_ok; then
    say "Node.js setup failed. Install Node.js 22.20 or newer from https://nodejs.org and run this script again."
    exit 1
  fi
}

ensure_node
say "Using Node.js $(node --version)"

if ! command -v npm >/dev/null 2>&1; then
  say "npm was not found with Node.js. Install Node.js 22.20 or newer from https://nodejs.org and run this script again."
  exit 1
fi

PREFIX="${HABIFF_RUME_NPM_PREFIX:-$RUME_HOME/npm}"
mkdir -p "$PREFIX" "$RUME_HOME/bin"

# Stop the running server before replacing its package files. `stop` only
# ends the process; config, history and wake.json stay in RUME_HOME.
OLD_BIN="$RUME_HOME/bin/habiff-rume"
if [ ! -x "$OLD_BIN" ] && [ -x "$PREFIX/bin/habiff-rume" ]; then
  OLD_BIN="$PREFIX/bin/habiff-rume"
fi
if [ -x "$OLD_BIN" ]; then
  say "Stopping the running Rume server before replacing it..."
  "$OLD_BIN" stop >/dev/null 2>&1 || true
fi

say "Installing Rume from $TARBALL_URL ..."
npm install -g --prefix "$PREFIX" --no-audit --no-fund "$TARBALL_URL"

BIN_SRC="$PREFIX/bin/habiff-rume"
if [ ! -x "$BIN_SRC" ]; then
  say "npm install finished, but $BIN_SRC was not created."
  exit 1
fi
PKG_JSON="$PREFIX/lib/node_modules/habiff-rume/package.json"
ACTUAL_VERSION="$(node -e 'const fs=require("fs");const p=process.argv[1];try{process.stdout.write(String(JSON.parse(fs.readFileSync(p,"utf8")).version||""))}catch(e){process.exit(2)}' "$PKG_JSON" 2>/dev/null || true)"
if [ -z "$ACTUAL_VERSION" ]; then
  say "Could not read the installed Rume version from $PKG_JSON."
  exit 1
fi
if [ "$ACTUAL_VERSION" != "$RUME_VERSION" ]; then
  say "Installed Rume v$ACTUAL_VERSION, but this installer expects v$RUME_VERSION."
  say "Use the installer that matches the package, or pass --tarball for Rume v$RUME_VERSION."
  exit 1
fi
say "Verified Rume v$ACTUAL_VERSION."
ln -sf "$BIN_SRC" "$RUME_HOME/bin/habiff-rume"

case "$(basename "${SHELL:-sh}")" in
  zsh) rc="$HOME/.zshrc" ;;
  bash) rc="$HOME/.bashrc" ;;
  *) rc="$HOME/.profile" ;;
esac
if [ ! -f "$rc" ]; then
  : > "$rc" 2>/dev/null || true
fi
path_line="$RUME_HOME/bin"
if [ -n "$INSTALLED_NODE_BIN" ]; then
  path_line="$INSTALLED_NODE_BIN:$path_line"
fi
if [ -f "$rc" ] && ! grep -F "$path_line" "$rc" >/dev/null 2>&1; then
  printf '\n# Added by the Rume installer\nexport PATH="%s:$PATH"\n' "$path_line" >> "$rc"
  say "Added $path_line to PATH in $rc."
fi

if [ "$RUN_SETUP" = "1" ]; then
  say "Setting up Rume..."
  PATH="$RUME_HOME/bin:$PATH" "$BIN_SRC" setup --connect-agents
  say ""
  say "Next: double-click the Rume desktop shortcut, or run: habiff-rume open"
else
  say "Installed Rume. Run: $BIN_SRC setup --connect-agents"
fi
