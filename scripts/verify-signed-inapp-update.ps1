$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') { throw 'Isolated runner required' }
$target = Join-Path $env:RUNNER_TEMP 'IslandNativeUpdateFixture'
function Run-Installer([string]$path, [string[]]$flags, [string]$phase) {
  Write-Output "BEGIN $phase"
  $p = Start-Process -FilePath $path -ArgumentList $flags -PassThru
  if (!$p.WaitForExit(120000)) { throw "Installer process did not exit: $phase" }
  if ($p.ExitCode -ne 0) { throw "Installer process returned $($p.ExitCode): $phase" }
  Start-Sleep -Seconds 3
  Write-Output "DONE $phase"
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
$pet = (Resolve-Path 'candidate/Dynamic.Island.Pet-Setup.exe').Path
$env:ISLAND_QA_EXE = Join-Path $target 'dynamic-island.exe'
Run-Installer $pet @('/S',"/D=$target") 'install Pet'
Stop-FixtureHost
if (!(Test-Path -LiteralPath $env:ISLAND_QA_EXE)) { throw 'Pet fixture installation failed' }
# Measure the actual expected executable in the ordinary NSIS package.
# Portable archives can instead retain Tauri's different bundle-type metadata.
Start-Sleep -Seconds 3
$regular = (Resolve-Path "candidate/Dynamic.Island_${env:VERSION}_x64-setup.exe").Path
$petHash = (Get-FileHash -LiteralPath $env:ISLAND_QA_EXE).Hash
Run-Installer $regular @('/S','/UPDATE',"/D=$target") 'measure ordinary NSIS host'
Stop-FixtureHost
$exactHash = (Get-FileHash -LiteralPath $env:ISLAND_QA_EXE).Hash
if ($petHash -ne $exactHash) { throw 'Exact standard and Pet NSIS host binaries differ' }
# Ordinary /UPDATE clears the explicit Pet installation marker. Restore it by
# running the original signed Pet NSIS, not by bypassing installer consent.
Start-Sleep -Seconds 3
Run-Installer $pet @('/S',"/D=$target") 'restore Pet setup consent marker'
Stop-FixtureHost
if ((Get-FileHash -LiteralPath $env:ISLAND_QA_EXE).Hash -ne $exactHash) { throw 'Pet reinstallation failed to preserve exact NSIS host' }
[IO.File]::WriteAllText((Join-Path (Resolve-Path candidate).Path 'host-sha256.txt'), $exactHash.ToLowerInvariant())
$fixture = (Resolve-Path 'updater-predecessor/dynamic-island.exe').Path
if ((Get-Item -LiteralPath $fixture).VersionInfo.ProductVersion -notlike '0.9.66*') { throw 'Wrong isolated QA predecessor version' }
Copy-Item -LiteralPath $fixture -Destination $env:ISLAND_QA_EXE -Force
[IO.File]::WriteAllText((Join-Path $profile 'settings.json'), '{"plugins.installed":[],"app.language":"en","app.automaticUpdates":false,"module.notifications.enabled":false,"island.hideInFullscreen":false,"island.avoidance.enabled":false,"test.upgrade.sentinel":"keep"}')
$gsudo = Join-Path $env:RUNNER_TEMP 'island-update-medium.zip'
$dir = Join-Path $env:RUNNER_TEMP 'island-update-medium'
curl.exe -fLsS --retry 4 'https://github.com/gerardog/gsudo/releases/download/v2.6.1/gsudo.portable.zip' -o $gsudo
if ((Get-FileHash $gsudo).Hash -ne '21130BF178D7B9891207F00BFF56F05B6B363CE9CEC7B2D084E45FB12EE51F44') { throw 'Medium-integrity launcher mismatch' }
Expand-Archive -LiteralPath $gsudo -DestinationPath $dir
$all = @(Get-ChildItem -LiteralPath $dir -Recurse -Filter gsudo.exe -File)
$medium = if ($all.Count -eq 1) { $all[0] } else { $all | Where-Object FullName -Match '(?i)x64' }
if (!$medium) { throw 'Could not find pinned launcher' }
$mediumLog = Join-Path $env:RUNNER_TEMP 'island-qa-integrity.txt'
$probeIntegrity = Start-Process -FilePath $medium.FullName -ArgumentList @('--integrity','Medium','--direct','whoami.exe','/groups') -PassThru -RedirectStandardOutput $mediumLog
if (!$probeIntegrity.WaitForExit(30000) -or $probeIntegrity.ExitCode -ne 0 -or !((Get-Content -Raw -LiteralPath $mediumLog) -match 'S-1-16-8192(\s|$)')) { throw 'Wrong tester security context' }
Write-Output 'Verified medium-integrity launcher'
Write-Output 'BEGIN create localhost certificate'
$cert = New-SelfSignedCertificate -DnsName localhost -Type SSLServerAuthentication -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddHours(2)
$cer = Join-Path $env:RUNNER_TEMP 'island-loopback.cer'
$pfx = Join-Path $env:RUNNER_TEMP 'island-loopback.pfx'
try {
  if ($cert.Thumbprint -notmatch '^[a-fA-F0-9]{40}$' -or $cert.NotAfter -gt (Get-Date).AddHours(3)) { throw 'Invalid VM-only certificate lifetime or thumbprint' }
  $names = @($cert.DnsNameList | ForEach-Object Unicode)
  if ($names.Count -ne 1 -or $names[0] -cne 'localhost' -or !($cert.EnhancedKeyUsageList.ObjectId -contains '1.3.6.1.5.5.7.3.1')) { throw 'Expected localhost-only Server Authentication certificate' }
  $env:ISLAND_QA_TLS_PASSWORD = [Guid]::NewGuid().ToString('N')
  $password = ConvertTo-SecureString $env:ISLAND_QA_TLS_PASSWORD -AsPlainText -Force
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $password | Out-Null
  Write-Output 'BEGIN temporarily trust localhost-only certificate on disposable GitHub VM'
  $trust = Start-Process certutil.exe -ArgumentList @('-f','-addstore','Root',"`"$cer`"") -PassThru -WindowStyle Hidden
  if (!$trust.WaitForExit(30000) -or $trust.ExitCode -ne 0 -or !(Test-Path -LiteralPath "Cert:\LocalMachine\Root\$($cert.Thumbprint)")) { throw 'Could not trust temporary localhost certificate' }
  Write-Output 'DONE trust localhost certificate'
  Write-Output 'BEGIN launch medium-integrity updater fixture'
  $command = @('--integrity','Medium','--direct','node.exe','scripts/verify-signed-inapp-update.mjs',"`"$env:ISLAND_QA_EXE`"","`"$pfx`"","`"$((Resolve-Path candidate).Path)`"",$env:VERSION)
  $probe = Start-Process -FilePath $medium.FullName -ArgumentList $command -PassThru -NoNewWindow
  if (!$probe.WaitForExit(450000)) { Stop-Process -Id $probe.Id -ErrorAction SilentlyContinue; throw 'Real signed updater fixture timed out' }
  if ($probe.ExitCode -ne 0) { throw 'Real signed updater fixture failed' }
  Write-Output 'DONE native updater verification'
} finally {
  Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $cer,$pfx -Force -ErrorAction SilentlyContinue
  Remove-Item Env:ISLAND_QA_TLS_PASSWORD -ErrorAction SilentlyContinue
}
 -or $cert.NotAfter -gt (Get-Date).AddHours(3)) { throw 'Invalid VM-only certificate lifetime or thumbprint' }
  $names = @($cert.DnsNameList | ForEach-Object Unicode)
  if ($names.Count -ne 1 -or $names[0] -cne 'localhost' -or !($cert.EnhancedKeyUsageList.ObjectId -contains '1.3.6.1.5.5.7.3.1')) { throw 'Expected localhost-only Server Authentication certificate' }
  $env:ISLAND_QA_TLS_PASSWORD = [Guid]::NewGuid().ToString('N')
  $password = ConvertTo-SecureString $env:ISLAND_QA_TLS_PASSWORD -AsPlainText -Force
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $password | Out-Null
  Write-Output 'BEGIN temporarily trust localhost-only certificate on disposable GitHub VM'
  $trust = Start-Process certutil.exe -ArgumentList @('-f','-addstore','Root',"`"$cer`"") -PassThru -WindowStyle Hidden
  if (!$trust.WaitForExit(30000) -or $trust.ExitCode -ne 0 -or !(Test-Path -LiteralPath "Cert:\LocalMachine\Root\$($cert.Thumbprint)")) { throw 'Could not trust temporary localhost certificate' }
  Write-Output 'DONE trust localhost certificate'
  Write-Output 'BEGIN launch medium-integrity updater fixture'
  $command = @('--integrity','Medium','--direct','node.exe','scripts/verify-signed-inapp-update.mjs',"`"$env:ISLAND_QA_EXE`"","`"$pfx`"","`"$((Resolve-Path candidate).Path)`"",$env:VERSION)
  $probe = Start-Process -FilePath $medium.FullName -ArgumentList $command -PassThru -NoNewWindow
  if (!$probe.WaitForExit(450000) -or $probe.ExitCode -ne 0) { throw 'Real signed updater fixture failed or timed out' }
  Write-Output 'DONE native updater verification'
} finally {
  Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $cer,$pfx -Force -ErrorAction SilentlyContinue
  Remove-Item Env:ISLAND_QA_TLS_PASSWORD -ErrorAction SilentlyContinue
}
