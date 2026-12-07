$ErrorActionPreference = 'Stop'
$zip = Join-Path $env:RUNNER_TEMP 'gsudo.zip'
Invoke-WebRequest 'https://github.com/gerardog/gsudo/releases/download/v2.6.1/gsudo.portable.zip' -OutFile $zip
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne '21130bf178d7b9891207f00bff56f05b6b363ce9cec7b2d084e45fb12ee51f44') { throw 'gsudo checksum mismatch' }
$launcher = Join-Path $env:RUNNER_TEMP 'gsudo'
Expand-Archive $zip $launcher
$launchers = @(Get-ChildItem $launcher -Recurse -Filter gsudo.exe -File)
$gsudo = if ($launchers.Count -eq 1) { $launchers[0] } else { $launchers | Where-Object { $_.DirectoryName -match '[\\/]x64($|[\\/])' } | Select-Object -First 1 }
if (!$gsudo) { throw 'Verified x64 launcher missing' }
$groups = & $gsudo.FullName --integrity Medium --direct whoami.exe /groups
if ($LASTEXITCODE -ne 0 -or !($groups -match 'S-1-16-8192(\s|$)')) { throw 'Could not obtain a standard-user desktop token' }

$baseline = Join-Path $env:RUNNER_TEMP 'smart-avoidance-baseline.zip'
$prefix = 'https://github.com/shawn89890916/windows-dynamic-island/releases/download/v0.9.8/Dynamic.Island_0.9.8_x64'
Invoke-WebRequest "$prefix-portable.zip" -OutFile $baseline
Invoke-WebRequest "$prefix-setup.exe" -OutFile (Join-Path $env:RUNNER_TEMP 'smart-avoidance-baseline-setup.exe')
Expand-Archive $baseline (Join-Path $env:RUNNER_TEMP 'smart-avoidance-baseline')
$candidate = Join-Path $env:RUNNER_TEMP 'smart-avoidance-candidate'
$null = New-Item -ItemType Directory $candidate
Copy-Item 'src-tauri/target/release/dynamic-island.exe' $candidate
$null = New-Item -ItemType File (Join-Path $candidate '.portable')
$env:ISLAND_AVOIDANCE_PLAYWRIGHT = Join-Path $env:RUNNER_TEMP 'island-playwright'
npm install --prefix $env:ISLAND_AVOIDANCE_PLAYWRIGHT playwright-core@1.58.2 --no-audit --no-fund
$installer = Get-ChildItem 'src-tauri/target/release/bundle/nsis/*setup.exe' | Select-Object -First 1
$env:ISLAND_AVOIDANCE_CANDIDATE = Join-Path $candidate 'dynamic-island.exe'
$env:ISLAND_AVOIDANCE_BASELINE = Join-Path $env:RUNNER_TEMP 'smart-avoidance-baseline/Dynamic Island/dynamic-island.exe'
$env:ISLAND_AVOIDANCE_CANDIDATE_INSTALLER = $installer.FullName
$env:ISLAND_AVOIDANCE_BASELINE_INSTALLER = Join-Path $env:RUNNER_TEMP 'smart-avoidance-baseline-setup.exe'
& $gsudo.FullName --integrity Medium --direct node.exe .github/qa/smart-avoidance.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
