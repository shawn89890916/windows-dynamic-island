$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') { throw 'Isolated runner required' }
$target = Join-Path $env:LOCALAPPDATA 'Dynamic Island'
function Run-Installer([string]$path, [string[]]$flags, [string]$phase) {
  Write-Output "BEGIN $phase"
  $p = Start-Process -FilePath $path -ArgumentList $flags -PassThru
  if (!$p.WaitForExit(120000)) { throw "Installer process did not exit: $phase" }
  if ($p.ExitCode -ne 0) { throw "Installer process returned $($p.ExitCode): $phase" }
  Start-Sleep -Seconds 3
  Write-Output "DONE $phase (exit $($p.ExitCode))"
}
function Stop-FixtureHost {
  # Only assembly-time hosts belonging to this disposable runner path.
  $hosts = @(Get-CimInstance Win32_Process -Filter "Name='dynamic-island.exe'" | Where-Object ExecutablePath -eq $env:ISLAND_QA_EXE)
  foreach ($item in $hosts) { Stop-Process -Id $item.ProcessId -ErrorAction Stop }
  for ($i=0; $i -lt 40; $i++) {
    if (!(Get-CimInstance Win32_Process -Filter "Name='dynamic-island.exe'" | Where-Object ExecutablePath -eq $env:ISLAND_QA_EXE)) {
      $petRoot = Join-Path $env:LOCALAPPDATA 'com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe'
      if (!(Get-CimInstance Win32_Process -Filter "Name='Coopanion.exe'" | Where-Object ExecutablePath -eq $petRoot)) { return }
    }
    Start-Sleep -Milliseconds 250
  }
  throw 'Fixture host stayed open before the updater experiment'
}
$profile = Join-Path $env:APPDATA 'com.heyyczer.dynamicisland'
$env:ISLAND_QA_EXE = Join-Path $target 'dynamic-island.exe'
$regular = (Resolve-Path "candidate/Dynamic.Island_${env:VERSION}_x64-setup.exe").Path
Run-Installer $regular @('/S') 'measure exact ordinary NSIS host in normal per-user install'
Stop-FixtureHost
$exactHash = (Get-FileHash -LiteralPath $env:ISLAND_QA_EXE).Hash
[IO.File]::WriteAllText((Join-Path (Resolve-Path candidate).Path 'host-sha256.txt'), $exactHash.ToLowerInvariant())
$remove = Join-Path $target 'uninstall.exe'
Run-Installer $remove @('/S') 'remove ordinary reference installation from the disposable VM'
Stop-FixtureHost
if (Test-Path -LiteralPath $env:ISLAND_QA_EXE) { throw 'Reference installation survived its own signed package uninstaller' }
# The updater must see a genuine predecessor registration. Never write the registry.
$pet = Join-Path $env:RUNNER_TEMP 'Official-v0.9.66-Pet-Setup.exe'
curl.exe -fLsS --retry 4 'https://github.com/shawn89890916/windows-dynamic-island/releases/download/v0.9.66/Dynamic.Island.Pet-Setup.exe' -o $pet
if ((Get-FileHash -LiteralPath $pet).Hash -ne 'B51C42061ECF6D2ACB0D3BF60164C7B1F53385F4CD88BA2E55B6A23381E80FE5') { throw 'Unexpected official Pet predecessor' }
Run-Installer $pet @('/S') 'install genuine Pet v0.9.66 into the normal per-user location'
Stop-FixtureHost
$uninstall = @(Get-ChildItem -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' | Get-ItemProperty | Where-Object DisplayName -eq 'Dynamic Island')
Write-Output ('HKCU actual predecessor registration: ' + ($uninstall | Select-Object DisplayName,DisplayVersion,InstallLocation | ConvertTo-Json -Compress))
if ($uninstall.Count -ne 1 -or $uninstall[0].DisplayVersion -notlike '0.9.66*') { throw 'The actual predecessor install registration does not match v0.9.66' }
$fixture = (Resolve-Path 'updater-predecessor/dynamic-island.exe').Path
if ((Get-Item -LiteralPath $fixture).VersionInfo.ProductVersion -notlike '0.9.66*') { throw 'Wrong isolated QA predecessor version' }
Copy-Item -LiteralPath $fixture -Destination $env:ISLAND_QA_EXE -Force
[IO.File]::WriteAllText((Join-Path $profile 'settings.json'), '{"plugins.installed":[],"app.language":"en","app.automaticUpdates":false,"module.notifications.enabled":false,"island.hideInFullscreen":false,"island.avoidance.enabled":false,"test.upgrade.sentinel":"keep"}')
# Elevated parent created and will remove this localhost-only TLS trust on the disposable runner.
# Run the fixture with the genuine standard-account token directly (no gsudo).
if (!$env:ISLAND_QA_EXPECT_SID -or !$env:ISLAND_QA_EXPECT_SESSION -or !$env:ISLAND_QA_TLS_PASSWORD) { throw 'Standard-user preflight not established' }
$pfx = (Resolve-Path 'localhost.pfx').Path
$debugKey = 'HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
$debugNames = @('com.heyyczer.dynamicisland','dynamic-island.exe')
$debugMade = @()
try {
  New-Item -Path $debugKey -Force | Out-Null
  foreach ($name in $debugNames) {
    if ($null -ne (Get-ItemProperty -LiteralPath $debugKey -Name $name -ErrorAction SilentlyContinue)) { throw 'Unexpected pre-existing app-specific WebView2 QA policy' }
    New-ItemProperty -LiteralPath $debugKey -Name $name -PropertyType String -Value '--remote-debugging-address=127.0.0.1 --remote-debugging-port=48357' | Out-Null
    $debugMade += $name
  }
  & node.exe scripts/verify-signed-inapp-update.mjs $env:ISLAND_QA_EXE $pfx (Resolve-Path candidate).Path $env:VERSION
  if ($LASTEXITCODE -ne 0) { throw 'Real signed standard-user updater fixture failed' }
  Write-Output 'DONE native updater verification'
} finally {
  foreach ($name in $debugMade) { Remove-ItemProperty -LiteralPath $debugKey -Name $name -ErrorAction SilentlyContinue }
}
