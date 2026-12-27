$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'A hosted Windows runner is required' }
$gsudoZip = Join-Path $env:RUNNER_TEMP 'island-0964-medium-launcher.zip'
$gsudoFolder = Join-Path $env:RUNNER_TEMP 'island-0964-medium-launcher'
Invoke-WebRequest 'https://github.com/gerardog/gsudo/releases/download/v2.6.1/gsudo.portable.zip' -OutFile $gsudoZip
if ((Get-FileHash $gsudoZip).Hash -ne '21130BF178D7B9891207F00BFF56F05B6B363CE9CEC7B2D084E45FB12EE51F44') { throw 'Runner launcher digest mismatch' }
Expand-Archive -LiteralPath $gsudoZip -DestinationPath $gsudoFolder
$launchers = @(Get-ChildItem -LiteralPath $gsudoFolder -Recurse -Filter gsudo.exe -File)
$launcher = if ($launchers.Count -eq 1) { $launchers[0] } else { $launchers | Where-Object FullName -Match '(?i)x64' }
if (!$launcher) { throw 'Missing medium-integrity launcher' }
if (!((& $launcher.FullName --integrity Medium --direct whoami.exe /groups) -match 'S-1-16-8192(\s|$)')) { throw 'Unexpected runner integrity' }
$target = Join-Path $env:RUNNER_TEMP 'IslandPetInstall'
$profile = Join-Path $env:APPDATA 'com.heyyczer.dynamicisland'
$marker = Join-Path $profile 'pet-setup.pending'
$settings = Join-Path $profile 'settings.json'
$env:ISLAND_QA_EXE = Join-Path $target 'dynamic-island.exe'
$pet = (Resolve-Path 'candidate/Dynamic.Island.Pet-Setup.exe').Path
$regular = (Resolve-Path "candidate/Dynamic.Island_${env:VERSION}_x64-setup.exe").Path
$upgrade = $env:ISLAND_QA_LXK_UPGRADE -eq 'true'
if ($upgrade) {
$oldVersion = if ($env:VERSION -in @('0.9.82','0.9.83','0.9.84','0.9.85') -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -eq 'true') { '0.9.72' } elseif ($env:VERSION -eq '0.9.85') { '0.9.84' } elseif ($env:VERSION -eq '0.9.84') { '0.9.83' } elseif ($env:VERSION -eq '0.9.83') { '0.9.82' } elseif ($env:VERSION -eq '0.9.82') { '0.9.81' } elseif ($env:VERSION -eq '0.9.81' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -eq 'true') { '0.9.72' } elseif ($env:VERSION -eq '0.9.81') { '0.9.80' } elseif ($env:VERSION -eq '0.9.79' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -ne 'true') { '0.9.78' } elseif ($env:VERSION -eq '0.9.78' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -ne 'true') { '0.9.77' } elseif ($env:VERSION -eq '0.9.77' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -ne 'true') { '0.9.76' } elseif ($env:VERSION -eq '0.9.76' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -ne 'true') { '0.9.75' } elseif ($env:VERSION -eq '0.9.75' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -ne 'true') { '0.9.74' } elseif ($env:VERSION -eq '0.9.74' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -ne 'true') { '0.9.73' } elseif ($env:VERSION -in @('0.9.73','0.9.74','0.9.75','0.9.76','0.9.77','0.9.78','0.9.79','0.9.80')) { '0.9.72' } elseif ($env:ISLAND_QA_PET_GEOMETRY -eq 'true') { '0.9.71' } elseif ($env:ISLAND_QA_RECONNECT -eq 'true') { '0.9.70' } elseif ($env:ISLAND_QA_YYQ -eq 'true') { '0.9.69' } elseif ($env:ISLAND_QA_BADGE_RELEASE -eq 'true') { '0.9.68' } else { '0.9.67' }
  $env:ISLAND_QA_PREDECESSOR = $oldVersion
  $oldHash = if ($oldVersion -eq '0.9.84') { '54e1e97b537a408b7b23575211ad159e331fa7581801e69bb624bbee4c9af92b' } elseif ($oldVersion -eq '0.9.83') { '7f8e0cc1dd1456115193f2359f842c7b82f2b434885f5e21cbc3014fa241411e' } elseif ($oldVersion -eq '0.9.82') { 'f461184c722164dbbd64cb1c2ddac3f78127703f687b15ee0454a3e08d241653' } elseif ($oldVersion -eq '0.9.81') { 'CC9D27C3B20707F12011D230E032CD9F0AB4F101B677A04862C4DEBA93D7C067' } elseif ($oldVersion -eq '0.9.80') { 'B8EA2E14CEDB7A2FE07FF4E017F34125366F2C376C35168ABDE95C915AC00B44' } elseif ($oldVersion -eq '0.9.78') { '014AAE4187122E5EB7CC7EF90C62B6B949B8ABD7C8870E3A41AB7B25CE955E7B' } elseif ($oldVersion -eq '0.9.77') { '56F462859E7BD17B8FC60E3F4EFB15C74FB53105402EC32FE84D086E8A830399' } elseif ($oldVersion -eq '0.9.76') { 'A6C84FB5427EE21A83BE6E480FEDE1AD7A48C3C0B504A4B327821600F0BAA0E1' } elseif ($oldVersion -eq '0.9.75') { '72E0F2BD6BA2E1DCA4E70F75B67F98C322CBC620EEA5DCE293E336767F0BD9F4' } elseif ($oldVersion -eq '0.9.74') { '3D1D2270C3789421841D2402279CFBB1868188C2AD7080F7AE579FE12A2983DE' } elseif ($oldVersion -eq '0.9.73') { '6A7A0979B46B77DB6F5F79ECEDC2B638500AB283C33D2AFDCF82031E08E80779' } elseif ($oldVersion -eq '0.9.72') { 'C7C9EE15A91C5D7BEF083E2BC0E3FD69B6113B6101A50619FCDC16F5DF7C711A' } elseif ($oldVersion -eq '0.9.71') { '405EA5D2FE1D8D39C4D8B95FB61845FEB7B08AD5E99FD3A809D2BF5A4B832B27' } elseif ($oldVersion -eq '0.9.70') { '79B7624B4962F9972E24F79E24BFB15099B9C0FAD56D45C94C9C165C52DE483B' } elseif ($oldVersion -eq '0.9.69') { 'C9810F62ABE89D5C3BB8EA81CFB9407DE5DD29192D6064898292FCD3D4193DF1' } elseif ($oldVersion -eq '0.9.68') { '9AB9102A5CE7D345C05A2EC3B6B345CF57DDE767B4EFB7196996C785E7786C03' } else { '8869227BFB6CF96051A1C3F67D8F5B37F36293397823A8278B465A9E536543F5' }
  $pet = Join-Path $env:RUNNER_TEMP "Island-Pet-official-$oldVersion.exe"
  curl.exe --retry 3 -fLsS "https://github.com/shawn89890916/windows-dynamic-island/releases/download/v$oldVersion/Dynamic.Island.Pet-Setup.exe" -o $pet
  if ((Get-FileHash -LiteralPath $pet).Hash -ne $oldHash) { throw 'Wrong official Pet predecessor' }
  $modes = if ($env:ISLAND_QA_EXPECT_LEGACY_HOLD -eq 'true') { @('predecessor','again') } else { @('predecessor','again','disabled') }
} else {
  $modes = @('restricted','invalid','fresh','again','disabled')
}
foreach ($mode in $modes) {
  $file = if ($mode -in @('again','disabled')) { $regular } else { $pet }
  $opts = if ($mode -in @('again','disabled')) { @('/S','/UPDATE',"/D=$target") } else { @('/S',"/D=$target") }
  $proc = Start-Process -FilePath $file -ArgumentList $opts -PassThru
  if (!$proc.WaitForExit(120000)) { throw "Installer timed out: $mode" }
  if ($proc.ExitCode -ne 0 -or !(Test-Path $env:ISLAND_QA_EXE)) { throw "Install failed: $mode" }
  if ((Test-Path $marker) -ne ($mode -notin @('again','disabled'))) { throw 'Wrong onboarding marker state' }
  if ($mode -eq 'restricted') {
    $hash = (Get-FileHash $env:ISLAND_QA_EXE).Hash
    [IO.File]::WriteAllText($settings, '{"plugins.installed":[],"plugins.restricted":true,"app.language":"en"}')
  } elseif ($mode -eq 'invalid') {
    $invalid = Join-Path $env:LOCALAPPDATA 'com.heyyczer.dynamicisland/coopanion/portable'
    New-Item -ItemType Directory -Path $invalid | Out-Null
    [IO.File]::WriteAllText((Join-Path $invalid 'unrecognized.txt'),'preserve')
    [IO.File]::WriteAllText($settings, '{"plugins.installed":[],"app.language":"en"}')
  } elseif ($mode -in @('fresh','predecessor')) {
    if (!$upgrade) {
    if ([IO.File]::ReadAllText((Join-Path $invalid 'unrecognized.txt')) -ne 'preserve') { throw 'Unrecognized data changed' }
    Rename-Item -LiteralPath $invalid -NewName 'fixture-preserved'
    }
    $hash = (Get-FileHash $env:ISLAND_QA_EXE).Hash

    [IO.File]::WriteAllText($settings, '{"plugins.installed":[],"app.language":"en","module.notifications.enabled":false,"island.hideInFullscreen":false,"island.avoidance.enabled":false}')
  } else {
    $applied = (Get-FileHash $env:ISLAND_QA_EXE).Hash
    if ($saved -ne (Get-FileHash $settings).Hash -or (!$upgrade -and $hash -ne $applied)) { throw 'Ordinary install changed the Pet profile or did not preserve same version host bytes' }
    if ($upgrade -and $mode -eq 'again') {
      if ($hash -eq $applied -or (Get-Item -LiteralPath $env:ISLAND_QA_EXE).VersionInfo.ProductVersion -notlike "$env:VERSION*") { throw 'Did not upgrade the actual previous Pet installation' }
      # The bilingual notice is checked independently; do not cover the drop target in this fixture.
      if ($env:ISLAND_QA_AUTOMATIC_UPDATE -ne 'true') {
        if ($env:ISLAND_QA_RECONNECT -eq 'true') {
          $data = Get-Content -Raw -LiteralPath $settings | ConvertFrom-Json -AsHashtable
          $data['plugins.automaticChecks'] = $false
          [IO.File]::WriteAllText($settings, ($data | ConvertTo-Json -Depth 64 -Compress))
        }

        [IO.File]::WriteAllText((Join-Path $profile 'update-last-launched'), $env:VERSION)
        Remove-Item -LiteralPath (Join-Path $profile 'update-notice.pending') -ErrorAction SilentlyContinue
      }

    }
  }
  & $launcher.FullName --integrity Medium --direct node.exe scripts/verify-pet-edition.mjs $mode
  if ($LASTEXITCODE) { throw "Pet mode failed: $mode" }
  Start-Sleep -Seconds 3
  if ($mode -eq 'again' -and $env:ISLAND_QA_AUTOMATIC_UPDATE -eq 'true' -and $env:ISLAND_QA_EXPECT_LEGACY_HOLD -ne 'true') {
    & $launcher.FullName --integrity Medium --direct node.exe scripts/verify-pet-edition.mjs hidden-restart
    if ($LASTEXITCODE) { throw 'Manually hidden pet auto-start guard failed' }
    Start-Sleep -Seconds 3
  }
  if ($mode -eq 'again') {
    $data = Get-Content -Raw -LiteralPath $settings | ConvertFrom-Json -AsHashtable
    $data['plugins.installed'][0].enabled = $false
    $data['plugins.installed'][0].customSettings.allowSidecar = $false
    [IO.File]::WriteAllText($settings, ($data | ConvertTo-Json -Depth 64 -Compress))
  }
  $saved = (Get-FileHash $settings).Hash
}

$nativeErrors = @()
if ($env:ISLAND_QA_YYQ -eq 'true' -and !$upgrade) {
  try {
    & $launcher.FullName --integrity Medium --direct node.exe scripts/verify-wolf-native-motion.mjs
    if ($LASTEXITCODE) { throw 'Actual YYQ desktop and dock motion failed' }
  } catch { $nativeErrors += "Native motion: $_" }
}

if ($env:ISLAND_QA_PET_GEOMETRY -eq 'true' -and !$upgrade) {
  try {
    & $launcher.FullName --integrity Medium --direct node.exe scripts/verify-pet-ink-on-established-bridge.mjs
    if ($LASTEXITCODE) { throw 'Native silhouette and geometry proof failed' }
  } catch { $nativeErrors += "Native alpha: $_" }
}

if ($nativeErrors.Count) { throw ($nativeErrors -join [Environment]::NewLine) }

