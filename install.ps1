# Rume one-line installer for Windows.
#
#   powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/Habiff/rume/main/install.ps1 | iex"
#
# Installs the pinned v0.4.0 release asset (never "latest"), verifies its
# SHA-256 and package version before stopping or replacing anything, then
# stops and verifies any previous Rume process. Config, history, wake.json and
# backups live in HABIFF_RUME_HOME and are never removed.
#
# Options (when the script is saved and run directly):
#   -TarballUrl <path-or-url>  Install another habiff-rume.tgz
#   -Checksum <sha256>         Required with a custom -TarballUrl; accepts sha256:<hex>
#   -NoSetup                   Install the command only; do not start Rume or add agent configs
param(
  [string]$TarballUrl = "https://github.com/Habiff/rume/releases/download/v0.4.0/habiff-rume.tgz",
  [string]$Checksum = "",
  [switch]$NoSetup
)

$ErrorActionPreference = "Stop"
$RumeVersion = "0.4.0"
$ReleaseBase = "https://github.com/Habiff/rume/releases/download/v$RumeVersion"
$DefaultTarball = "$ReleaseBase/habiff-rume.tgz"
$CustomTarball = $TarballUrl -ne $DefaultTarball

if ($env:HABIFF_RUME_TARBALL_URL) {
  $TarballUrl = $env:HABIFF_RUME_TARBALL_URL
  $CustomTarball = $TarballUrl -ne $DefaultTarball
}
if ($env:HABIFF_RUME_CHECKSUM) {
  $Checksum = $env:HABIFF_RUME_CHECKSUM
}
if ($env:HABIFF_RUME_NO_SETUP -eq "1") {
  $NoSetup = $true
}

function Fail([string]$message, [int]$code = 1) {
  Write-Host $message -ForegroundColor Red
  exit $code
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

function ConvertTo-Sha256([string]$value) {
  if (-not $value) { return $null }
  $text = $value.Trim()
  if ($text -match '^(?i)sha256:(.+)$') { $text = $Matches[1] }
  if ($text -notmatch '^[0-9a-fA-F]{64}$') { return $null }
  return $text.ToLowerInvariant()
}

function Get-Sha256([string]$path) {
  try {
    return (Get-FileHash -LiteralPath $path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
  } catch {
    return $null
  }
}

function Get-RumeCommand([string]$root) {
  if (-not $root) { return $null }
  foreach ($candidate in @(
    (Join-Path $root "habiff-rume.cmd"),
    (Join-Path (Join-Path $root "bin") "habiff-rume.cmd"),
    (Join-Path (Join-Path $root "bin") "habiff-rume.exe"),
    (Join-Path $root "rume.exe")
  )) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  return $null
}

function Find-RumeLaunchers([string]$rumeHome, [string]$prefix) {
  $found = New-Object System.Collections.Generic.List[string]
  $roots = @(
    $rumeHome,
    (Join-Path $rumeHome "bin"),
    $prefix,
    (Join-Path $prefix "bin"),
    (Join-Path $env:LOCALAPPDATA "Programs\Rume"),
    (Join-Path $env:LOCALAPPDATA "Programs\Rume\bin")
  )
  foreach ($root in $roots) {
    $cmd = Get-RumeCommand $root
    if ($cmd -and -not $found.Contains($cmd)) { $found.Add($cmd) }
  }
  $fromPath = Get-Command habiff-rume -ErrorAction SilentlyContinue
  if ($fromPath -and $fromPath.Source -and -not $found.Contains($fromPath.Source)) {
    $found.Add($fromPath.Source)
  }
  return $found
}

function Stop-RumeLauncher([string]$launcher) {
  Write-Host "Stopping the previous Rume server ($launcher)..."
  $output = & $launcher stop 2>&1
  $code = $LASTEXITCODE
  if ($code -ne 0) {
    Fail "Rume stop failed for $launcher (exit $code). The existing install was not replaced.`n$output"
  }
}

function Test-RumeRunning([string]$launcher, [string]$rumeHome) {
  # A live launcher must report running; we never scan or kill command lines.
  $output = & $launcher status --json 2>&1
  $code = $LASTEXITCODE
  $text = ($output | Out-String).Trim()
  if ($code -eq 0) {
    if ($text) {
      try {
        $status = $text | ConvertFrom-Json -ErrorAction Stop
        if ($status.running -eq $true) { return $true }
      } catch {
        return $true
      }
    }
    return $true
  }
  $pidFile = Join-Path $rumeHome "rume.pid"
  if (Test-Path -LiteralPath $pidFile) {
    $raw = (Get-Content -LiteralPath $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    $oldPid = 0
    if ([int]::TryParse([string]$raw, [ref]$oldPid) -and $oldPid -gt 0) {
      try {
        Get-Process -Id $oldPid -ErrorAction Stop | Out-Null
        return $true
      } catch {
        return $false
      }
    }
  }
  return $false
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
    Fail "Could not install Node.js automatically. Install Node.js 22.20 or newer from https://nodejs.org/en/download and run this script again."
  }
}

Write-Host "Using Node.js $(& node -v)"

$rumeHome = if ($env:HABIFF_RUME_HOME) { $env:HABIFF_RUME_HOME } else { Join-Path $env:USERPROFILE ".habiff-rume" }
$prefix = if ($env:HABIFF_RUME_NPM_PREFIX) { $env:HABIFF_RUME_NPM_PREFIX } else { Join-Path $rumeHome "npm" }
$work = Join-Path ([IO.Path]::GetTempPath()) ("rume-install-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$archive = Join-Path $work "habiff-rume.tgz"
$inspect = Join-Path $work "inspect"
New-Item -ItemType Directory -Force -Path $inspect | Out-Null

try {
  Write-Host "Downloading Rume v$RumeVersion from $TarballUrl ..."
  if ($TarballUrl -match '^https?://') {
    try {
      Invoke-WebRequest -Uri $TarballUrl -OutFile $archive -UseBasicParsing -ErrorAction Stop
    } catch {
      Fail "Could not download $TarballUrl. The existing install was not changed.`n$($_.Exception.Message)"
    }
  } else {
    if (-not (Test-Path -LiteralPath $TarballUrl)) { Fail "Tarball not found: $TarballUrl" }
    Copy-Item -LiteralPath $TarballUrl -Destination $archive -Force
  }
  if (-not (Test-Path -LiteralPath $archive) -or (Get-Item -LiteralPath $archive).Length -le 0) {
    Fail "The Rume package download was empty. The existing install was not changed."
  }

  # Resolve the expected checksum before stopping or replacing anything.
  $expected = $null
  if ($Checksum) {
    $expected = ConvertTo-Sha256 $Checksum
    if (-not $expected) { Fail "The supplied -Checksum is not a valid SHA-256 value. The existing install was not changed." }
  } elseif (-not $CustomTarball) {
    $sums = Join-Path $work "SHA256SUMS"
    try {
      Invoke-WebRequest -Uri "$ReleaseBase/SHA256SUMS" -OutFile $sums -UseBasicParsing -ErrorAction Stop
    } catch {
      Fail "Could not download Rume v$RumeVersion SHA256SUMS. The existing install was not changed."
    }
    $entry = Get-Content -LiteralPath $sums -ErrorAction SilentlyContinue |
      Where-Object { $_ -match '^\s*([0-9a-fA-F]{64})\s+\*?habiff-rume\.tgz\s*$' } |
      Select-Object -First 1
    if ($entry -and $entry -match '^\s*([0-9a-fA-F]{64})') { $expected = $Matches[1].ToLowerInvariant() }
    if (-not $expected) { Fail "SHA256SUMS has no valid entry for habiff-rume.tgz. The existing install was not changed." }
  } else {
    Fail "A custom -TarballUrl requires -Checksum <sha256> (or HABIFF_RUME_CHECKSUM). The existing install was not changed."
  }

  $actual = Get-Sha256 $archive
  if (-not $actual) { Fail "Could not compute the Rume package SHA-256. The existing install was not changed." }
  if ($actual -ne $expected) {
    Fail "SHA-256 mismatch for the Rume package: expected $expected, got $actual. The existing install was not changed."
  }
  Write-Host "Verified Rume package SHA-256 $($actual.Substring(0, 12))..."

  # Extract/inspect in temp first: a wrong package never touches the live one.
  $tar = Get-Command tar -ErrorAction SilentlyContinue
  if (-not $tar) { Fail "tar is required to inspect the Rume package before installation. The existing install was not changed." }
  & $tar.Source -xzf $archive -C $inspect
  if ($LASTEXITCODE -ne 0) { Fail "Could not extract the Rume package for inspection. The existing install was not changed." }
  $packageJson = Join-Path $inspect "package\package.json"
  if (-not (Test-Path -LiteralPath $packageJson)) { Fail "The archive has no package/package.json. The existing install was not changed." }
  try {
    $packageVersion = (Get-Content -LiteralPath $packageJson -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop).version
  } catch {
    Fail "Could not read the archived Rume package version. The existing install was not changed."
  }
  if ($packageVersion -ne $RumeVersion) {
    Fail "Downloaded Rume v$packageVersion, but this installer requires v$RumeVersion. The existing install was not changed."
  }

  New-Item -ItemType Directory -Force -Path $prefix | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $rumeHome "bin") | Out-Null
  $launchers = Find-RumeLaunchers $rumeHome $prefix
  foreach ($launcher in $launchers) { Stop-RumeLauncher $launcher }

  # Verify the old process is gone before replacing files. Never kill by
  # command line; only the discovered Rume launcher's own stop/status and the
  # Rume-owned PID file are used.
  foreach ($launcher in $launchers) {
    if (Test-RumeRunning $launcher $rumeHome) {
      Fail "The previous Rume server ($launcher) is still running after stop. Stop it and run this installer again; nothing was replaced."
    }
  }
  if ($launchers.Count -eq 0 -and (Test-RumeRunning "" $rumeHome)) {
    Fail "A previous Rume process is still running. Stop it and run this installer again; nothing was replaced."
  }

  Write-Host "Installing verified Rume v$RumeVersion into $prefix ..."
  & npm install -g --prefix "$prefix" --no-audit --no-fund "$archive"
  if ($LASTEXITCODE -ne 0) {
    Fail "npm install failed (exit $LASTEXITCODE). Check the network connection and try again." $LASTEXITCODE
  }

  $cmd = Get-RumeCommand $prefix
  if (-not $cmd) { Fail "npm install finished, but habiff-rume was not found in $prefix." }
  $binDir = Split-Path -Parent $cmd

  $packageJson = Join-Path $prefix "node_modules\habiff-rume\package.json"
  if (-not (Test-Path $packageJson)) {
    $packageJson = Join-Path $prefix "lib\node_modules\habiff-rume\package.json"
  }
  if (-not (Test-Path $packageJson)) { Fail "Could not find the installed Rume package metadata." }
  try {
    $actualVersion = (& node -e 'const fs=require("fs");const p=process.argv[1];try{process.stdout.write(String(JSON.parse(fs.readFileSync(p,"utf8")).version||""))}catch(e){process.exit(2)}' "$packageJson")
    if ($LASTEXITCODE -ne 0) { throw "version reader exited $LASTEXITCODE" }
  } catch {
    Fail "Could not read the installed Rume version from $packageJson."
  }
  if ($actualVersion -ne $RumeVersion) {
    Fail "Installed Rume v$actualVersion, but this installer expects v$RumeVersion."
  }
  Write-Host "Verified Rume v$actualVersion."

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
    $env:HABIFF_RUME_LAUNCHER = $cmd
    & $cmd setup --connect-agents
    if ($LASTEXITCODE -ne 0) { Fail "Rume setup failed (exit $LASTEXITCODE)." $LASTEXITCODE }
    Write-Host ""
    Write-Host "Next: run habiff-rume open, or use the Rume shortcut. Keep the private owner link secret."
  } else {
    Write-Host "Installed Rume. Run: `"$cmd`" setup --connect-agents"
  }
} finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}