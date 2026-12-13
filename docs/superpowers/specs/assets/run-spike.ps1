# Map Maker -> After Effects throwaway test launcher.
# Finds After Effects, runs ae-spike.jsx in it, waits for the .aep, and prints the log.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$jsx = Join-Path $here 'ae-spike.jsx'
$aep = Join-Path $here 'ae-spike.aep'
$logFile = Join-Path $here 'ae-spike-log.txt'
Remove-Item $aep, $logFile -ErrorAction SilentlyContinue

Write-Host '--- Looking for After Effects ---'
$found = @()

# 1. Default install folders
foreach ($root in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
  if (-not $root) { continue }
  Get-ChildItem (Join-Path $root 'Adobe') -Directory -Filter 'Adobe After Effects*' -ErrorAction SilentlyContinue | ForEach-Object {
    $exe = Join-Path $_.FullName 'Support Files\AfterFX.exe'
    if (Test-Path $exe) { Write-Host "Folder scan:  $exe"; $found += $exe }
  }
}

# 2. Registry (covers custom install locations)
Get-ChildItem 'HKLM:\SOFTWARE\Adobe\After Effects' -ErrorAction SilentlyContinue | ForEach-Object {
  $p = (Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).InstallPath
  if ($p) {
    $exe = Join-Path $p 'AfterFX.exe'
    Write-Host "Registry:     $($_.PSChildName) -> $exe (exists: $(Test-Path $exe))"
    if (Test-Path $exe) { $found += $exe }
  }
}

$found = @($found | Select-Object -Unique | Sort-Object -Descending)
if (-not $found) { Write-Host 'After Effects not found by either method.'; exit 1 }
$exe = $found[0]
$running = [bool](Get-Process AfterFX -ErrorAction SilentlyContinue)
Write-Host "Using: $exe"
Write-Host "AE already running: $running"

Write-Host '--- Launching ---'
$start = Get-Date
# AE 2027 ignores -r when forwarding to an open window; -s with $.evalFile works.
$jsxFwd = $jsx -replace '\\', '/'
Start-Process -FilePath $exe -ArgumentList "-s `"`$.evalFile(new File('$jsxFwd'));`""

Write-Host 'Waiting up to 5 minutes for the log file (watch AE for any prompts and note them)...'
while (-not (Test-Path $logFile) -and ((Get-Date) - $start).TotalSeconds -lt 300) { Start-Sleep -Seconds 2 }

$elapsed = [int]((Get-Date) - $start).TotalSeconds
Write-Host "--- Result after $elapsed s ---"
Write-Host ".aep exists: $(Test-Path $aep)"
if (Test-Path $logFile) { Get-Content $logFile } else { Write-Host 'No log file. Check AE for an alert or prompt.' }
