# Installs the new Iris interface (site_classic) next to an existing Iris.bat.
# Keeps the old interface as site_classic_backup_<date>, adds a desktop shortcut and starts Iris.
# Works in Windows PowerShell 5.1 and PowerShell 7. ASCII only on purpose (5.1 reads scripts as ANSI).
param(
  [string]$Target = '',
  [switch]$NoStart,
  [switch]$NoShortcut
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$newSite = Join-Path $here 'site_classic'

function Test-IrisFolder([string]$dir) {
  if (-not $dir) { return $false }
  return (Test-Path -LiteralPath (Join-Path $dir 'Iris.bat')) -and
         (Test-Path -LiteralPath (Join-Path (Join-Path $dir 'iris') 'classic_server.py'))
}

if (-not (Test-Path -LiteralPath (Join-Path $newSite 'index.html'))) {
  throw 'The site_classic folder is missing next to this installer. Unzip the whole archive first, then run Install-Iris.bat again.'
}

# 1. find the Iris folder (the one with Iris.bat and iris\classic_server.py)
if (-not $Target) {
  $docs = [Environment]::GetFolderPath('MyDocuments')
  $guess = if ($docs) { Join-Path $docs 'kozim ai' } else { '' }
  if (Test-IrisFolder $guess) {
    $Target = $guess
  } elseif ($env:USERPROFILE) {
    Write-Host 'Looking for the Iris folder (this can take a minute)...'
    $found = Get-ChildItem -LiteralPath $env:USERPROFILE -Filter 'Iris.bat' -Recurse -Depth 6 -ErrorAction SilentlyContinue |
      Where-Object { Test-IrisFolder $_.DirectoryName } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($found) { $Target = $found.DirectoryName }
  }
}
if (-not (Test-IrisFolder $Target)) {
  throw 'Could not find the Iris folder (the one that has Iris.bat and the iris folder). Run the installer with the folder named, for example: Install-Iris.bat "C:\Users\User\Documents\kozim ai"'
}
$Target = (Resolve-Path -LiteralPath $Target).Path
Write-Host "Iris folder: $Target"
$oldSite = Join-Path $Target 'site_classic'

# 2. stop a running Iris, so nothing holds the old files
try {
  Get-NetTCPConnection -LocalPort 8780 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $_.OwningProcess)
    if ($p.CommandLine -match 'server\.py') {
      Write-Host 'Closing the running Iris...'
      Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 800
    }
  }
} catch { }

# 3. keep the old interface, put the new one in its place
if ((Resolve-Path -LiteralPath $newSite).Path -eq $oldSite) {
  Write-Host 'The new interface is already in the Iris folder.'
} else {
  $backup = $null
  if (Test-Path -LiteralPath $oldSite) {
    $backup = Join-Path $Target ('site_classic_backup_' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    Move-Item -LiteralPath $oldSite -Destination $backup
    Write-Host "Old interface kept as: $backup"
  }
  try {
    Copy-Item -LiteralPath $newSite -Destination $oldSite -Recurse
    if (-not (Test-Path -LiteralPath (Join-Path (Join-Path $oldSite 'js') 'core.js'))) { throw 'the copied files are incomplete' }
  } catch {
    if (Test-Path -LiteralPath $oldSite) { Remove-Item -LiteralPath $oldSite -Recurse -Force }
    if ($backup) { Move-Item -LiteralPath $backup -Destination $oldSite }
    throw "Could not copy the new interface, the old one is back in place: $($_.Exception.Message)"
  }
  Write-Host 'New interface installed.'
}

# 4. desktop shortcut that starts Iris and opens the browser
if (-not $NoShortcut) {
  try {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut((Join-Path $desktop 'Iris.lnk'))
    $link.TargetPath = Join-Path $Target 'Iris.bat'
    $link.WorkingDirectory = $Target
    $link.Description = 'Start Iris and open it in the browser'
    $link.Save()
    Write-Host 'Desktop shortcut "Iris" created: double-click it to open Iris.'
  } catch {
    Write-Host "Could not create the desktop shortcut ($($_.Exception.Message)). Iris.bat in the Iris folder works the same."
  }
}

# 5. start Iris (Iris.bat opens the browser at http://127.0.0.1:8780)
if (-not $NoStart) {
  Write-Host 'Starting Iris... the browser opens by itself in a few seconds.'
  Start-Process -FilePath (Join-Path $Target 'Iris.bat') -WorkingDirectory $Target
}
