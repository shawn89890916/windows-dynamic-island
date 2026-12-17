# Run after staging the standard NSIS in candidate/. Reuse the exact compiled
# application, identity, updater channel and plugin protocol. No sidecar inside.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$dir = 'src-tauri/target/release'
$regular = "candidate/Dynamic.Island_${env:VERSION}_x64-setup.exe"
$standard = (Get-FileHash -LiteralPath $regular).Hash
$binary = (Get-FileHash "$dir/dynamic-island.exe").Hash
$hooks = 'src-tauri/windows/pet-generated.nsh'
$config = 'src-tauri/tauri.pet.generated.json'
if ((Test-Path $hooks) -or (Test-Path $config)) { throw 'Unexpected generated inputs' }
try {
  [IO.File]::WriteAllText($hooks, "!define DI_PET_SETUP 1`n" + [IO.File]::ReadAllText('src-tauri/windows/hooks.nsh'))
  [IO.File]::WriteAllText($config, '{"bundle":{"windows":{"allowDowngrades":false,"nsis":{"installerHooks":"./windows/pet-generated.nsh"}}}}')
  bun run tauri bundle --features coopanion --bundles nsis --config $config
  if ($binary -ne (Get-FileHash "$dir/dynamic-island.exe").Hash) { throw 'Application binary changed' }
  $files = @(Get-ChildItem "$dir/bundle/nsis" -Filter '*-setup.exe' -File)
  if ($files.Count -ne 1 -or (Get-FileHash $files[0].FullName).Hash -eq $standard) { throw 'Distinct Pet NSIS expected' }
  $pet = 'candidate/Dynamic.Island.Pet-Setup.exe'
  Copy-Item -LiteralPath $files[0].FullName -Destination $pet
  Copy-Item -LiteralPath "$($files[0].FullName).sig" -Destination "$pet.sig"
  if ($standard -ne (Get-FileHash -LiteralPath $regular).Hash) { throw 'Ordinary installer changed' }
} finally {
  Remove-Item -LiteralPath $config,$hooks -ErrorAction SilentlyContinue
}
