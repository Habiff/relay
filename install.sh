#!/bin/sh
# Rume one-line installer for macOS and Linux.
#
#   curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh | sh
#
# Installs the pinned v0.4.0 release asset (never "latest"), verifies its
# SHA-256 before stopping or replacing an existing install, and preserves
# config, history, wake.json and backups in HABIFF_RUME_HOME.
#
# Options:
#   --tarball <path-or-url>  Install another habiff-rume.tgz
#   --checksum <sha256>      Required with a custom --tarball (or SHA256SUMS entry
#                            for the pinned release); accepts sha256:<hex>
#   --no-setup               Install the command only; do not start Rume or add agent configs
#   -h, --help               Show this help
set -eu

REPO_URL="https://github.com/Habiff/rume"
RUME_VERSION="0.4.0"
RELEASE_BASE="$REPO_URL/releases/download/v$RUME_VERSION"
DEFAULT_TARBALL_URL="$RELEASE_BASE/habiff-rume.tgz"
TARBALL_URL="$DEFAULT_TARBALL_URL"
CHECKSUM="${HABIFF_RUME_CHECKSUM:-}"
RUME_HOME="${HABIFF_RUME_HOME:-$HOME/.habiff-rume}"
RUN_SETUP=1
INSTALLED_NODE_BIN=""
CUSTOM_TARBALL=0

say() {
  printf '%s\n' "$*"
}

fail() {
  say "$*" >&2
  exit 1
}

have() {
  command -v "$1" >/dev/null 2>&1
}

usage() {
  cat <<'EOF'
Rume installer for macOS and Linux

Usage:
  curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh | sh
  sh install.sh [--tarball <path-or-url>] [--checksum <sha256>] [--no-setup]

What it does:
  1. Requires curl, tar, Node.js 22.20+ and npm (installs Node.js 24 for Rume
     only after checking every required tool and verifying its checksum).
  2. Downloads the pinned Rume v0.4.0 tarball plus the release SHA256SUMS.
     A custom tarball requires --checksum. Nothing is stopped or replaced
     until the archive checksum and package/package.json version match.
  3. Stops and verifies any previous Rume process, then installs into
     $HABIFF_RUME_HOME/npm and links $HABIFF_RUME_HOME/bin/habiff-rume.
     Existing config, history, wake.json and backups are preserved.
  4. Adds the launcher folder to PATH and runs setup unless --no-setup.

Environment:
  HABIFF_RUME_HOME          Rume data and install folder (default ~/.habiff-rume)
  HABIFF_RUME_NPM_PREFIX    npm install prefix (default $HABIFF_RUME_HOME/npm)
  HABIFF_RUME_TARBALL_URL   Custom package URL/path (requires HABIFF_RUME_CHECKSUM)
  HABIFF_RUME_CHECKSUM      SHA-256 for a custom package
  HABIFF_RUME_NO_SETUP=1    Same as --no-setup
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --tarball)
      shift
      [ $# -gt 0 ] || fail "Option --tarball needs a value."
      TARBALL_URL="$1"
      CUSTOM_TARBALL=1
      ;;
    --tarball=*)
      TARBALL_URL="${1#*=}"
      CUSTOM_TARBALL=1
      ;;
    --checksum)
      shift
      [ $# -gt 0 ] || fail "Option --checksum needs a value."
      CHECKSUM="$1"
      ;;
    --checksum=*)
      CHECKSUM="${1#*=}"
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
if [ "$TARBALL_URL" != "$DEFAULT_TARBALL_URL" ]; then
  CUSTOM_TARBALL=1
fi
if [ "${HABIFF_RUME_NO_SETUP:-}" = "1" ]; then
  RUN_SETUP=0
fi

# Fail closed on missing tools before touching an existing install. These are
# also needed to inspect the package before the old process is stopped.
for tool in curl tar node npm mktemp uname basename grep awk tr; do
  if ! have "$tool"; then
    if [ "$tool" = node ] || [ "$tool" = npm ]; then
      continue # ensure_node below installs a private runtime
    fi
    fail "Required tool '$tool' was not found. Install it and run this script again; the existing Rume install was not changed."
  fi
done

sha256_file() {
  file="$1"
  if have sha256sum; then
    sha256sum "$file" | awk '{ print $1 }'
  elif have shasum; then
    shasum -a 256 "$file" | awk '{ print $1 }'
  elif have openssl; then
    openssl dgst -sha256 "$file" | awk '{ print $NF }'
  else
    return 1
  fi
}

if ! have sha256sum && ! have shasum && ! have openssl; then
  fail "A SHA-256 tool is required (sha256sum, shasum, or openssl). Install one and run this script again; the existing Rume install was not changed."
fi

normalize_checksum() {
  value="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  case "$value" in
    sha256:*) value="${value#sha256:}" ;;
  esac
  if ! printf '%s' "$value" | grep -Eq '^[a-f0-9]{64}$'; then
    return 1
  fi
  printf '%s\n' "$value"
}

node_ok() {
  have node || return 1
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22 || (a===22 && b>=20) ? 0 : 1)' >/dev/null 2>&1
}

install_node() {
  say "Node.js 22.20 or newer is required. Installing Node.js 24 for Rume..."
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  arch="$(uname -m)"
  case "$os-$arch" in
    darwin-arm64) node_platform="darwin-arm64" ;;
    darwin-x86_64) node_platform="darwin-x64" ;;
    linux-x86_64) node_platform="linux-x64" ;;
    linux-aarch64|linux-arm64) node_platform="linux-arm64" ;;
    *)
      fail "Automatic Node.js install is not supported on $os-$arch. Install Node.js 22.20 or newer and run this script again."
      ;;
  esac
  have curl || fail "curl is required to install Node.js."
  have tar || fail "tar is required to install Node.js."
  node_sums="$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt)" || fail "Could not download the Node.js checksum list."
  [ -n "$node_sums" ] || fail "The Node.js checksum list was empty."
  node_file="$(printf '%s\n' "$node_sums" | grep -o "node-v[0-9][0-9.]*-$node_platform.tar.gz" | head -n 1 || true)"
  if [ -z "$node_file" ]; then
    fail "Could not find a Node.js download for $node_platform."
  fi
  expected_node="$(printf '%s\n' "$node_sums" | awk -v file="$node_file" '$2 == file { print $1; exit }')"
  if ! expected_node="$(normalize_checksum "$expected_node")"; then
    fail "Node.js published an invalid or missing checksum for $node_file."
  fi
  node_root="$RUME_HOME/node"
  mkdir -p "$node_root"
  node_archive="$node_root/node-download.tar.gz"
  say "Downloading $node_file ..."
  curl -fsSL "https://nodejs.org/dist/latest-v24.x/$node_file" -o "$node_archive" || fail "Could not download Node.js."
  actual_node="$(sha256_file "$node_archive")" || fail "Could not hash the Node.js download."
  if [ "$actual_node" != "$expected_node" ]; then
    rm -f "$node_archive"
    fail "Checksum verification failed for $node_file. The existing Rume install was not changed."
  fi
  rm -rf "$node_root/extract" "$node_root/current"
  mkdir -p "$node_root/extract"
  tar -xzf "$node_archive" -C "$node_root/extract"
  node_folder="$(basename "$node_file" .tar.gz)"
  mv "$node_root/extract/$node_folder" "$node_root/current"
  rm -rf "$node_root/extract" "$node_archive"
  INSTALLED_NODE_BIN="$node_root/current/bin"
  PATH="$node_root/current/bin:$PATH"
  export PATH
  node_ok || fail "Node.js setup failed. Install Node.js 22.20 or newer and run this script again."
}

if ! node_ok; then
  install_node
fi
say "Using Node.js $(node --version)"
if ! have npm; then
  fail "npm was not found with Node.js. Install Node.js 22.20 or newer and run this script again."
fi

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rume-install.XXXXXX")" || fail "Could not create a temporary folder."
trap 'rm -rf "$WORK_DIR"' EXIT HUP INT TERM
ARCHIVE="$WORK_DIR/habiff-rume.tgz"

case "$TARBALL_URL" in
  http://*|https://*)
    say "Downloading Rume v$RUME_VERSION from $TARBALL_URL ..."
    curl -fsSL "$TARBALL_URL" -o "$ARCHIVE" || fail "Could not download $TARBALL_URL."
    ;;
  *)
    [ -f "$TARBALL_URL" ] || fail "Tarball not found: $TARBALL_URL"
    cp "$TARBALL_URL" "$ARCHIVE"
    ;;
esac
[ -s "$ARCHIVE" ] || fail "The Rume package download was empty."

# Resolve and verify the checksum before stopping or replacing anything.
if [ -n "$CHECKSUM" ]; then
  expected="$(normalize_checksum "$CHECKSUM")" || fail "The supplied --checksum is not a valid SHA-256 value."
elif [ "$CUSTOM_TARBALL" = "0" ]; then
  SUMS="$WORK_DIR/SHA256SUMS"
  curl -fsSL "$RELEASE_BASE/SHA256SUMS" -o "$SUMS" || fail "Could not download the Rume v$RUME_VERSION SHA256SUMS; refusing to install an unverified package."
  [ -s "$SUMS" ] || fail "The Rume v$RUME_VERSION SHA256SUMS file was empty."
  expected="$(awk '$2 == "habiff-rume.tgz" || $2 == "*habiff-rume.tgz" { print $1; exit }' "$SUMS")"
  expected="$(normalize_checksum "$expected")" || fail "SHA256SUMS has no valid entry for habiff-rume.tgz."
else
  fail "A custom --tarball requires --checksum <sha256> (or HABIFF_RUME_CHECKSUM) so the package can be verified."
fi
actual="$(sha256_file "$ARCHIVE")" || fail "Could not hash the Rume package."
[ "$actual" = "$expected" ] || fail "SHA-256 mismatch for the Rume package: expected $expected, got $actual. The existing install was not changed."
say "Verified Rume package SHA-256 ${actual%.????????????????????????????????????????????????????????????}…"

# Inspect the package version before stopping the old server or replacing files.
PACKAGE_VERSION="$(tar -xOf "$ARCHIVE" package/package.json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{try{process.stdout.write(String(JSON.parse(s).version||""))}catch(e){process.exit(2)}})' 2>/dev/null || true)"
if [ -z "$PACKAGE_VERSION" ]; then
  fail "Could not read package/package.json from the Rume archive. The existing install was not changed."
fi
if [ "$PACKAGE_VERSION" != "$RUME_VERSION" ]; then
  fail "Downloaded Rume v$PACKAGE_VERSION, but this installer requires v$RUME_VERSION. The existing install was not changed."
fi

PREFIX="${HABIFF_RUME_NPM_PREFIX:-$RUME_HOME/npm}"
mkdir -p "$PREFIX" "$RUME_HOME/bin"

# Discover native and npm launchers so an install of either kind is stopped.
OLD_BIN=""
for candidate in \
  "$RUME_HOME/bin/habiff-rume" \
  "$PREFIX/bin/habiff-rume" \
  "$PREFIX/habiff-rume" \
  /usr/local/bin/habiff-rume \
  /usr/bin/habiff-rume \
  /Applications/Rume.app/Contents/MacOS/rume
do
  if [ -x "$candidate" ]; then
    OLD_BIN="$candidate"
    break
  fi
done
if [ -z "$OLD_BIN" ] && have habiff-rume; then
  OLD_BIN="$(command -v habiff-rume)"
fi

pid_is_alive() {
  [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null
}

if [ -n "$OLD_BIN" ]; then
  say "Stopping the previous Rume server ($OLD_BIN)..."
  "$OLD_BIN" stop >/dev/null 2>&1 || true
fi

OLD_PID=""
if [ -f "$RUME_HOME/rume.pid" ]; then
  OLD_PID="$(tr -dc '0-9' < "$RUME_HOME/rume.pid" | head -c 10 || true)"
fi
if pid_is_alive "$OLD_PID"; then
  fail "The previous Rume process ($OLD_PID) is still running. Stop it with 'habiff-rume stop' and run this installer again; nothing was replaced."
fi
if [ -n "$OLD_BIN" ]; then
  if "$OLD_BIN" status --json >/dev/null 2>&1; then
    fail "The previous Rume server still answers after stop. Stop it and run this installer again; nothing was replaced."
  fi
fi

say "Installing verified Rume v$RUME_VERSION into $PREFIX ..."
npm install -g --prefix "$PREFIX" --no-audit --no-fund "$ARCHIVE"

BIN_SRC="$PREFIX/bin/habiff-rume"
if [ ! -x "$BIN_SRC" ] && [ -x "$PREFIX/habiff-rume" ]; then
  BIN_SRC="$PREFIX/habiff-rume"
fi
[ -x "$BIN_SRC" ] || fail "npm install finished, but the habiff-rume launcher was not created under $PREFIX."
PKG_JSON=""
for candidate in "$PREFIX/lib/node_modules/habiff-rume/package.json" "$PREFIX/node_modules/habiff-rume/package.json"; do
  if [ -f "$candidate" ]; then
    PKG_JSON="$candidate"
    break
  fi
done
[ -n "$PKG_JSON" ] || fail "Could not find the installed Rume package metadata."
ACTUAL_VERSION="$(node -e 'const fs=require("fs");const p=process.argv[1];try{process.stdout.write(String(JSON.parse(fs.readFileSync(p,"utf8")).version||""))}catch(e){process.exit(2)}' "$PKG_JSON" 2>/dev/null || true)"
[ "$ACTUAL_VERSION" = "$RUME_VERSION" ] || fail "Installed Rume v${ACTUAL_VERSION:-unknown}, but v$RUME_VERSION was required."

ln -sf "$BIN_SRC" "$RUME_HOME/bin/habiff-rume"
say "Verified Rume v$ACTUAL_VERSION."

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
  HABIFF_RUME_LAUNCHER="$RUME_HOME/bin/habiff-rume" PATH="$RUME_HOME/bin:$PATH" "$BIN_SRC" setup --connect-agents
  say ""
  say "Next: run habiff-rume open, or use the Rume shortcut. Keep the private owner link secret."
else
  say "Installed Rume. Run: $BIN_SRC setup --connect-agents"
fi