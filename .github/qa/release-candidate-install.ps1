param(
    [Parameter(Mandatory)] [string]$Directory,
    [Parameter(Mandatory)] [string]$Version
)
$ErrorActionPreference = 'Stop'
$installDir = Join-Path $env:RUNNER_TEMP ("island-release-smoke-" + [Guid]::NewGuid())
$installer = Join-Path $Directory "Dynamic.Island_${Version}_x64-setup.exe"
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:RUNNER_TEMP ("island-release-webview-" + [Guid]::NewGuid())
$process = $null
try {
    $setup = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$installDir") -PassThru -Wait
    if ($setup.ExitCode -ne 0) { throw "NSIS exit code: $($setup.ExitCode)" }
    $exe = Join-Path $installDir 'dynamic-island.exe'
    if (!(Test-Path -LiteralPath $exe)) { throw 'The signed candidate did not install the app' }
    $process = Start-Process -FilePath $exe -PassThru
    $deadline = (Get-Date).AddSeconds(35)
    do {
        $process.Refresh()
        if ($process.HasExited) { throw "Installed Island exited: $($process.ExitCode)" }
        $webview = Get-CimInstance Win32_Process -Filter "Name = 'msedgewebview2.exe'" |
            Where-Object { $_.CommandLine -like "*$env:WEBVIEW2_USER_DATA_FOLDER*" }
        if ($webview) { break }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    if (!$webview) { throw 'Installed Island did not start its WebView2 process' }
    Write-Host "Signed NSIS installed and launched its own WebView2."
} finally {
    if ($process -and !$process.HasExited) { Stop-Process -Id $process.Id -Force }
}
