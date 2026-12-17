$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') { throw 'Isolated runner required' }
$target = Join-Path $env:RUNNER_TEMP 'IslandNativeUpdateFixture'
$profile = Join-Path $env:APPDATA 'com.heyyczer.dynamicisland'
$pet = (Resolve-Path 'candidate/Dynamic.Island.Pet-Setup.exe').Path
$proc = Start-Process $pet -ArgumentList @('/S',"/D=$target") -Wait -PassThru
$env:ISLAND_QA_EXE = Join-Path $target 'dynamic-island.exe'
if ($proc.ExitCode -ne 0 -or !(Test-Path -LiteralPath $env:ISLAND_QA_EXE)) { throw 'Pet fixture installation failed' }
# Measure the actual expected executable in the ordinary NSIS package.
# Portable archives can instead retain Tauri's different bundle-type metadata.
Start-Sleep -Seconds 3
$regular = (Resolve-Path "candidate/Dynamic.Island_${env:VERSION}_x64-setup.exe").Path
$petHash = (Get-FileHash -LiteralPath $env:ISLAND_QA_EXE).Hash
$ordinary = Start-Process $regular -ArgumentList @('/S','/UPDATE',"/D=$target") -Wait -PassThru
if ($ordinary.ExitCode -ne 0) { throw 'Could not stage exact ordinary NSIS host' }
$exactHash = (Get-FileHash -LiteralPath $env:ISLAND_QA_EXE).Hash
if ($petHash -ne $exactHash) { throw 'Exact standard and Pet NSIS host binaries differ' }
# Ordinary /UPDATE clears the explicit Pet installation marker. Restore it by
# running the original signed Pet NSIS, not by bypassing installer consent.
Start-Sleep -Seconds 3
$proc = Start-Process $pet -ArgumentList @('/S',"/D=$target") -Wait -PassThru
if ($proc.ExitCode -ne 0 -or (Get-FileHash -LiteralPath $env:ISLAND_QA_EXE).Hash -ne $exactHash) { throw 'Pet reinstallation failed to preserve exact NSIS host' }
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
if (!$medium -or !((& $medium.FullName --integrity Medium --direct whoami.exe /groups) -match 'S-1-16-8192(\s|$)')) { throw 'Wrong tester security context' }
$cert = New-SelfSignedCertificate -DnsName localhost -Type SSLServerAuthentication -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddHours(2)
$cer = Join-Path $env:RUNNER_TEMP 'island-loopback.cer'
$pfx = Join-Path $env:RUNNER_TEMP 'island-loopback.pfx'
try {
  $env:ISLAND_QA_TLS_PASSWORD = [Guid]::NewGuid().ToString('N')
  $password = ConvertTo-SecureString $env:ISLAND_QA_TLS_PASSWORD -AsPlainText -Force
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $password | Out-Null
  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
  & $medium.FullName --integrity Medium --direct node.exe scripts/verify-signed-inapp-update.mjs $env:ISLAND_QA_EXE $pfx (Resolve-Path candidate).Path $env:VERSION
  if ($LASTEXITCODE) { throw 'Real signed updater fixture failed' }
} finally {
  Remove-Item -LiteralPath "Cert:\CurrentUser\Root\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $cer,$pfx -Force -ErrorAction SilentlyContinue
  Remove-Item Env:ISLAND_QA_TLS_PASSWORD -ErrorAction SilentlyContinue
}
