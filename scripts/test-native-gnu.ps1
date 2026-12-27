# GNU Windows test harness only. Tauri attaches its manifest to bins, not lib tests.
# Use GCC's per-invocation object search path so the system default stays untouched.
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$previousManifest = $env:ISLAND_GNU_TEST_MANIFEST_DIR
Push-Location $repo
try {
    $dir = (New-Item -ItemType Directory -Force -Path native-preview/target/gnu-tests).FullName
    $manifest = (Resolve-Path src-tauri/app.manifest).Path.Replace('\', '/')
    $rc = Join-Path $dir 'test.rc'
    Set-Content -LiteralPath $rc -Value ('1 24 "' + $manifest + '"') -Encoding utf8NoBOM
    windres -i $rc -O coff -o (Join-Path $dir 'default-manifest.o')
    if ($LASTEXITCODE) { throw 'Windows manifest compilation failed' }
    $env:ISLAND_GNU_TEST_MANIFEST_DIR = $dir
    cargo test --lib --locked --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu -- --quiet
    if ($LASTEXITCODE) { throw "Backend tests failed ($LASTEXITCODE)" }
} finally {
    $env:ISLAND_GNU_TEST_MANIFEST_DIR = $previousManifest
    Pop-Location
}
