# Rume one-line installer for Windows.
#
#   powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/Habiff/rume/main/install.ps1 | iex"
#
# Options (when the script is saved and run directly):
#   -TarballUrl <path-or-url>  Install from another habiff-rume.tgz (default: latest GitHub Release)
#   -NoSetup                   Install the command only; do not start Rume or add agent configs
param(
  [string]$TarballUrl = "https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz",
  [switch]$NoSetup
)

$ErrorActionPreference = "Stop"

if ($env:HABIFF_RUME_TARBALL_URL) {
  $TarballUrl = $env:HABIFF_RUME_TARBALL_URL
}
if ($env:HABIFF_RUME_NO_SETUP -eq "1") {
  $NoSetup = $true
}

function Test-NodeOk {
  try {
    $version = (& node -v 2>$null)
    if (-not $version) { return $false }
    $match = [regex]::Match($version.Trim(), '^v(\d+)\.(\d+)')
    if (-not $match.Success) { return $false }
    $major = [int]$match.Groups[1].Value
    $minor = [int]$match.Groups[2].Value
    return ($major -gt 22) -or ($major -eq 22 -and $minor -ge 20)
  } catch {
    return $false
  }
}

if (-not (Test-NodeOk)) {
  Write-Host "Node.js 22.20 or newer is required. Installing Node.js LTS..."
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    & winget install --id OpenJS.NodeJS.LTS --exact --accept-package-agreements --accept-source-agreements
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machinePath;$userPath"
  }
  if (-not (Test-NodeOk)) {
    Write-Host "Could not install Node.js automatically. Install Node.js 22.20 or newer from https://nodejs.org/en/download and run this script again."
    exit 1
  }
}

Write-Host "Using Node.js $(& node -v)"

$rumeHome = if ($env:HABIFF_RUME_HOME) { $env:HABIFF_RUME_HOME } else { Join-Path $env:USERPROFILE ".habiff-rume" }
$prefix = Join-Path $rumeHome "npm"
New-Item -ItemType Directory -Force -Path $prefix | Out-Null

Write-Host "Installing Rume from $TarballUrl ..."
& npm install -g --prefix "$prefix" --no-audit --no-fund "$TarballUrl"
if ($LASTEXITCODE -ne 0) {
  Write-Host "npm install failed. Check the network connection and try again."
  exit $LASTEXITCODE
}

# On Windows, npm -g --prefix puts the .cmd shim in the prefix folder.
$binDir = $prefix
$cmd = Join-Path $prefix "habiff-rume.cmd"
if (-not (Test-Path $cmd)) {
  $altCmd = Join-Path (Join-Path $prefix "bin") "habiff-rume.cmd"
  if (Test-Path $altCmd) {
    $binDir = Join-Path $prefix "bin"
    $cmd = $altCmd
  } else {
    Write-Host "npm install finished, but habiff-rume.cmd was not found in $prefix."
    exit 1
  }
}

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
$parts = @()
if ($userPath) { $parts = $userPath -split ';' | Where-Object { $_ } }
if (-not ($parts | Where-Object { $_ -ieq $binDir })) {
  $newPath = (($parts + $binDir) -join ';')
  [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
  Write-Host "Added $binDir to your user PATH."
}
$env:Path = "$binDir;$env:Path"

if (-not $NoSetup) {
  Write-Host "Setting up Rume..."
  & $cmd setup --connect-agents
  Write-Host ""
  Write-Host "Next: double-click the Rume desktop shortcut, or run: habiff-rume open"
} else {
  Write-Host "Installed Rume. Run: `"$cmd`" setup --connect-agents"
}
