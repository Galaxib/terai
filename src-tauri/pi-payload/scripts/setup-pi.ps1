param(
  [string]$AppDir = "",
  [switch]$Force
)
# Installs the bundled pi runtime into the standard per-user locations, but
# only when pi is not already present on this computer.
$ErrorActionPreference = 'Continue'

if (-not $AppDir) {
  $AppDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
}
$payload = Join-Path $AppDir 'pi-payload'
$profileDir = $env:USERPROFILE
$localDir = $env:LOCALAPPDATA
$agent = Join-Path $profileDir '.pi\agent'
$piBin = Join-Path $agent 'bin'
$piCmd = Join-Path $piBin 'pi.cmd'
$nodeDir = Join-Path $localDir 'pi-node\current'
$nodeExe = Join-Path $nodeDir 'node.exe'

function Test-PiExisting {
  if ((Test-Path (Join-Path $agent 'install\current-version')) -and (Test-Path $piCmd)) { return $true }
  $cmd = Get-Command pi.cmd -CommandType Application -ErrorAction SilentlyContinue
  if ($cmd) { return $true }
  return $false
}

$existing = Test-PiExisting
$installedNow = $false

if (-not $existing -or $Force) {
  $srcAgent = Join-Path $payload 'agent'
  $srcNode = Join-Path $payload 'node\node.exe'
  if (-not (Test-Path $srcAgent) -or -not (Test-Path $srcNode)) {
    Write-Host 'pi payload is missing from the TerAI installation.'
    exit 2
  }
  New-Item -ItemType Directory -Force -Path $agent | Out-Null
  New-Item -ItemType Directory -Force -Path $nodeDir | Out-Null
  Get-ChildItem -LiteralPath $srcAgent -Force | ForEach-Object {
    $dest = Join-Path $agent $_.Name
    if (Test-Path $dest) { Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue }
    Move-Item -LiteralPath $_.FullName -Destination $dest -Force -ErrorAction Stop
  }
  Move-Item -LiteralPath $srcNode -Destination $nodeExe -Force -ErrorAction Stop

  # Rewrite the managed-install marker to point at this computer's profile (UTF-8, no BOM).
  $markerPath = Join-Path $agent 'install\managed-install.json'
  try {
    $marker = @{
      kind        = 'pi-managed-install'
      schemaVersion = 1
      layout      = 'releases-v1'
      entrypoint  = @{ type = 'script'; path = $piCmd }
    }
    $json = $marker | ConvertTo-Json -Depth 5
    [System.IO.File]::WriteAllText($markerPath, $json, (New-Object System.Text.UTF8Encoding($false)))
  } catch { }

  # Add pi's bin directory and the node runtime to the user PATH when missing.
  try {
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    if ($null -eq $userPath) { $userPath = '' }
    $parts = @($userPath -split ';' | Where-Object { $_ -ne '' })
    foreach ($dir in @($piBin, $nodeDir)) {
      $found = $false
      foreach ($p in $parts) {
        if ($p.TrimEnd('\') -ieq $dir.TrimEnd('\')) { $found = $true; break }
      }
      if (-not $found) { $parts += $dir }
    }
    $newPath = ($parts -join ';')
    if ($newPath -ne $userPath) {
      [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
      try {
        Add-Type -Namespace TeraiNative -Name Env -MemberDefinition '[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, int Msg, IntPtr wParam, string lParam, int fuFlags, int uTimeout, out IntPtr lpdwResult);' -ErrorAction Stop
        $res = [IntPtr]::Zero
        [TeraiNative.Env]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [IntPtr]::Zero, 'Environment', 2, 5000, [ref]$res) | Out-Null
      } catch { }
    }
  } catch { }

  # Keep the helper scripts (installed next to TerAI) but drop the ~200 MB payload copy.
  foreach ($dir in @((Join-Path $payload 'agent'), (Join-Path $payload 'node'))) {
    if (Test-Path $dir) {
      try {
        $markerFile = Join-Path $agent 'install\managed-install.json'
        # Only delete payload directories; reachable only after the move above.
        Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
      } catch { }
    }
  }
  $installedNow = $true
  Write-Host 'pi installed.'
} else {
  Write-Host 'Existing pi installation detected; keeping it.'
  foreach ($dir in @((Join-Path $payload 'agent'), (Join-Path $payload 'node'))) {
    if (Test-Path $dir) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

# Verify pi runs (uses the bundled node runtime through pi.cmd).
if (Test-Path $piCmd) {
  try {
    $ver = & $piCmd --version 2>$null | Select-Object -First 1
    Write-Host ('pi version: ' + $ver)
  } catch {
    Write-Host ('pi verification skipped: ' + $_.Exception.Message)
  }
}

if ($installedNow) { exit 0 } else { exit 10 }
