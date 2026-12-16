# Disposable GitHub Windows runner only. Earlier acceptance installed 0.9.63
# and upgraded it to the exact candidate in CoopanionHostCandidate.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'A hosted Windows runner is required' }
$release = 'https://github.com/shawn89890916/windows-dynamic-island/releases/download/v0.9.58'
$zip = Join-Path $env:RUNNER_TEMP 'island-0964-original-sidecar.zip'
$env:ISLAND_QA_PLUGIN = Join-Path $env:RUNNER_TEMP 'island-0964-original-plugin.json'
Invoke-WebRequest "$release/Coopanion-0.2.28-starry-wolf-win-x64-portable.zip" -OutFile $zip
Invoke-WebRequest "$release/com.island.coopanion-0.1.1.island-plugin.json" -OutFile $env:ISLAND_QA_PLUGIN
if ((Get-FileHash $zip).Hash -ne '38F6C618E845864B0DCDDAD1193C84802CA624F4176BF9DC348B4154E0317631') { throw 'Official desktop pet digest mismatch' }
if ((Get-FileHash $env:ISLAND_QA_PLUGIN).Hash -ne 'E0001ABA6375B9B5C8619FD10A1363D4B40EEE3BC9280B3B124474A266CCE669') { throw 'Official plugin digest mismatch' }

$target = Join-Path $env:LOCALAPPDATA 'com.heyyczer.dynamicisland/coopanion/portable'
if (Test-Path -LiteralPath $target) { throw 'The runner already has a desktop pet' }
Expand-Archive -LiteralPath $zip -DestinationPath $target
node scripts/verify-coopanion-predecessor.mjs $target
$gsudoZip = Join-Path $env:RUNNER_TEMP 'island-0964-medium-launcher.zip'
$gsudoFolder = Join-Path $env:RUNNER_TEMP 'island-0964-medium-launcher'
Invoke-WebRequest 'https://github.com/gerardog/gsudo/releases/download/v2.6.1/gsudo.portable.zip' -OutFile $gsudoZip
if ((Get-FileHash $gsudoZip).Hash -ne '21130BF178D7B9891207F00BFF56F05B6B363CE9CEC7B2D084E45FB12EE51F44') { throw 'Runner launcher digest mismatch' }
Expand-Archive -LiteralPath $gsudoZip -DestinationPath $gsudoFolder
$launchers = @(Get-ChildItem -LiteralPath $gsudoFolder -Recurse -Filter gsudo.exe -File)
$launcher = if ($launchers.Count -eq 1) { $launchers[0] } else { $launchers | Where-Object FullName -Match '(?i)x64' }
if (!$launcher) { throw 'Missing medium-integrity launcher' }
if (!((& $launcher.FullName --integrity Medium --direct whoami.exe /groups) -match 'S-1-16-8192(\s|$)')) { throw 'Unexpected runner integrity' }
$env:ISLAND_QA_EXE = Join-Path $env:RUNNER_TEMP 'CoopanionHostCandidate/dynamic-island.exe'
& $launcher.FullName --integrity Medium --direct node.exe scripts/verify-coopanion-native-release.mjs

& $launcher.FullName --integrity Medium --direct node.exe scripts/verify-wolf-native-motion.mjs
