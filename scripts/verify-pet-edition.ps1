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
$upgrade = $env:ISLAND_PET_LIFECYCLE -eq 'upgrade'
if ($upgrade) {
  $pet = Join-Path $env:RUNNER_TEMP 'Island-v0.9.66-Pet-Setup.exe'
  curl.exe --retry 4 -fLsS 'https://github.com/shawn89890916/windows-dynamic-island/releases/download/v0.9.66/Dynamic.Island.Pet-Setup.exe' -o $pet
  if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $pet).Hash -ne 'B51C42061ECF6D2ACB0D3BF60164C7B1F53385F4CD88BA2E55B6A23381E80FE5') { throw 'Official Pet predecessor digest mismatch' }
  $modes = @('fresh','again','disabled')
} else {
  $modes = @('restricted','invalid','fresh','again','disabled')
}
foreach ($mode in $modes) {
  $file = if ($mode -in @('again','disabled')) { $regular } else { $pet }
  $opts = if ($mode -in @('again','disabled')) { @('/S','/UPDATE',"/D=$target") } else { @('/S',"/D=$target") }
  $proc = Start-Process -FilePath $file -ArgumentList $opts -PassThru -Wait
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
  } elseif ($mode -eq 'fresh') {
    if (!$upgrade) {
      if ([IO.File]::ReadAllText((Join-Path $invalid 'unrecognized.txt')) -ne 'preserve') { throw 'Unrecognized data changed' }
      Rename-Item -LiteralPath $invalid -NewName 'fixture-preserved'
    }
    $hash = (Get-FileHash $env:ISLAND_QA_EXE).Hash

    [IO.File]::WriteAllText($settings, '{"plugins.installed":[],"app.language":"en","module.notifications.enabled":false,"island.hideInFullscreen":false,"island.avoidance.enabled":false}')
  } else {
    $applied = (Get-FileHash $env:ISLAND_QA_EXE).Hash
    if ($saved -ne (Get-FileHash $settings).Hash -or (!$upgrade -and $hash -ne $applied)) { throw 'Ordinary update changed Pet profile or same-version host binary' }
    if ($upgrade -and $mode -eq 'again') {
      if ($hash -eq $applied -or (Get-Item -LiteralPath $env:ISLAND_QA_EXE).VersionInfo.ProductVersion -notlike "$env:VERSION*") { throw 'Actual predecessor was not upgraded' }
      # This test is about retaining the Pet, not dismissing the release notice.
      [IO.File]::WriteAllText((Join-Path $profile 'update-last-launched'), $env:VERSION)
    }
  }
  & $launcher.FullName --integrity Medium --direct node.exe scripts/verify-pet-edition.mjs $mode
  if ($LASTEXITCODE) { throw "Pet mode failed: $mode" }
  Start-Sleep -Seconds 3
  if ($mode -eq 'again') {
    $data = Get-Content -Raw -LiteralPath $settings | ConvertFrom-Json -AsHashtable
    $data['plugins.installed'][0].enabled = $false
    $data['plugins.installed'][0].customSettings.allowSidecar = $false
    [IO.File]::WriteAllText($settings, ($data | ConvertTo-Json -Depth 64 -Compress))
  }
  $saved = (Get-FileHash $settings).Hash
}

if (!$upgrade) {
  & $launcher.FullName --integrity Medium --direct node.exe scripts/verify-wolf-native-motion.mjs --signed-geometry
  if ($LASTEXITCODE) { throw 'Windows native replay and pixel geometry failed' }
}
