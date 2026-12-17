param([switch]$ExpectNone)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Only hosted QA' }
$exe = Join-Path $env:LOCALAPPDATA 'com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe'
$hosts = @(Get-CimInstance Win32_Process -Filter "Name='Coopanion.exe'" | Where-Object { $_.ExecutablePath -eq $exe -and $_.CommandLine -match '--pet-host' })
if ($ExpectNone) {
  if ($hosts.Count) { throw 'Unexpected managed pet started while hidden' }
  exit 0
}
if ($hosts.Count -ne 1) { throw 'Expected one isolated native pet process' }
Write-Output ($hosts[0].ProcessId.ToString() + ':' + $hosts[0].CreationDate.ToFileTimeUtc())
