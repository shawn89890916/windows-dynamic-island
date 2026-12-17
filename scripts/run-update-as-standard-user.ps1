param(
  [ValidateSet('Outer','Preflight','Run')][string]$Phase = 'Outer',
  [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version = '0.9.67',
  [string]$Stage,
  [ValidatePattern('^S-1-5-21-[0-9-]+$')][string]$ExpectedSid,
  [int]$ExpectedSession
)
$ErrorActionPreference = 'Stop'
if ($Phase -eq 'Outer') {
  if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') { throw 'Disposable hosted Windows runner only' }
  if ($Version -ne $env:VERSION -or $env:SOURCE_SHA -ne 'dcf039ceb4bee618e76be82321c684c8751208f2') { throw 'Wrong frozen .67 source' }
  $caller = [Security.Principal.WindowsIdentity]::GetCurrent()
  $session = (Get-Process -Id $PID).SessionId
  if ($session -eq 0) { throw 'Runner has no interactive session' }
  $id = [Guid]::NewGuid().ToString('N').Substring(0,10)
  $name = "IslandQA$id"
  $stagePath = Join-Path (Join-Path $env:PUBLIC 'Documents') $name
  $password = ConvertTo-SecureString ("Za7!" + [Guid]::NewGuid().ToString('N') + '!q') -AsPlainText -Force
  $user = $null
  $cert = $null
  try {
    $user = New-LocalUser -Name $name -Password $password -Description 'Disposable Island signed-update acceptance' -AccountExpires (Get-Date).AddHours(1)
    $sid = $user.SID.Value
    $usersGroup = [Security.Principal.SecurityIdentifier]'S-1-5-32-545'
    if (!(Get-LocalGroupMember -SID $usersGroup | Where-Object { $_.SID.Value -eq $sid })) {
      Add-LocalGroupMember -SID $usersGroup -Member $user -ErrorAction Stop
    }
    New-Item -ItemType Directory -Path $stagePath | Out-Null
    & icacls.exe $stagePath '/inheritance:r' '/grant:r' "*${sid}:(OI)(CI)M" "*$($caller.User.Value):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'QA-only directory ACL did not apply' }
    $scriptDir = New-Item -ItemType Directory -Path (Join-Path $stagePath 'scripts')
    $qaTools = @('run-update-as-standard-user.ps1','verify-signed-inapp-update.ps1','verify-signed-inapp-update.mjs','verify-pet-hwnd.ps1','island-relaunch-diagnostic.ps1')
    foreach ($script in $qaTools) { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $script) -Destination $scriptDir.FullName }
    # True GUI/token gate must pass before any installer, certificate or large artifact.
    function Run-SameDesktop([string]$step, [int]$timeout){
      $runner = Join-Path $scriptDir.FullName 'run-update-as-standard-user.ps1'
      $credential = [PSCredential]::new(".\$name", $password)
      $args = '-NoProfile -NonInteractive -File "'+$runner+'" -Phase '+$step+' -Version '+$Version+' -Stage "'+$stagePath+'" -ExpectedSid '+$sid+' -ExpectedSession '+$session
      try {
        $proc = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Credential $credential -LoadUserProfile -WorkingDirectory $stagePath -ArgumentList $args -PassThru
      } catch {
        throw ('Could not launch genuinely standard runner user: ' + $_.Exception.Message)
      }
      if (!$proc.WaitForExit($timeout)) {
        Stop-Process -Id $proc.Id -ErrorAction SilentlyContinue
        throw "Standard-user $step timed out (session=$session)"
      }
      $transcript = Join-Path $stagePath "$step.log"
      if (Test-Path -LiteralPath $transcript) { Get-Content -LiteralPath $transcript }
      if ($proc.ExitCode -ne 0) { throw "Standard-user $step exit=$($proc.ExitCode); no approval to proceed" }
    }
    Run-SameDesktop Preflight 25000
    if (!(Test-Path -LiteralPath (Join-Path $stagePath 'preflight.pass'))) { throw 'Standard-user desktop preflight evidence missing' }
    Write-Output 'Genuine standard-user GUI preflight passed; staging frozen test only'
    $nodeDir = New-Item -ItemType Directory -Path (Join-Path $stagePath 'node')
    Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination $nodeDir.FullName
    foreach ($folder in @('candidate','updater-predecessor')) { Copy-Item -LiteralPath (Resolve-Path $folder).Path -Destination $stagePath -Recurse }
    $cert = New-SelfSignedCertificate -DnsName localhost -Type SSLServerAuthentication -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddHours(1)
    if (-not $cert -or @($cert.DnsNameList.Unicode).Count -ne 1 -or $cert.DnsNameList.Unicode -cne 'localhost' -or $cert.Thumbprint -notmatch '^[A-Fa-f0-9]{40}$') { throw 'Invalid localhost-only short-lived certificate' }
    $tlsPassword = [Guid]::NewGuid().ToString('N')
    $pfx = Join-Path $stagePath 'localhost.pfx'
    $cer = Join-Path $stagePath 'localhost.cer'
    Export-Certificate -Cert $cert -FilePath $cer | Out-Null
    Export-PfxCertificate -Cert $cert -FilePath $pfx -Password (ConvertTo-SecureString $tlsPassword -AsPlainText -Force) | Out-Null
    [IO.File]::WriteAllText((Join-Path $stagePath 'localhost.pass'), $tlsPassword)
    Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
    Run-SameDesktop Run 640000
  } finally {
    if ($cert) {
      Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
    }
    if ($user) {
      $sid = $user.SID.Value
      # Disposable account's exact installed path only. Never touch stock Coopanion or any other account.
      $profile = Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'" -ErrorAction SilentlyContinue
      if ($profile) {
        $hostPath = Join-Path $profile.LocalPath 'AppData\Local\Dynamic Island\dynamic-island.exe'
        $petPath = Join-Path $profile.LocalPath 'AppData\Local\com.heyyczer.dynamicisland\coopanion\portable\Coopanion.exe'
        Get-CimInstance -ClassName Win32_Process -Filter "Name='dynamic-island.exe' or Name='Coopanion.exe'" -ErrorAction SilentlyContinue |
          Where-Object { $_.ExecutablePath -ieq $hostPath -or $_.ExecutablePath -ieq $petPath } |
          ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
        if (!$profile.Loaded) { $profile | Remove-CimInstance -ErrorAction SilentlyContinue }
      }
      Remove-LocalUser -SID $user.SID -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $stagePath) { Remove-Item -LiteralPath $stagePath -Recurse -Force -ErrorAction SilentlyContinue }
  }
  exit 0
}
if (!$Stage -or !$ExpectedSid -or $ExpectedSession -le 0) { throw 'Expected isolated QA account and interactive session' }
Set-Location -LiteralPath $Stage
# CreateProcessWithLogonW may inherit the caller's TEMP/TMP, which is inaccessible
# from the standard account. Use only the private QA stage until AppData is proven.
if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne $ExpectedSid) { throw 'Wrong fixture user SID' }
$testTemp = (New-Item -ItemType Directory -Path (Join-Path $Stage 'test-temp') -Force).FullName
$env:TEMP = $testTemp
$env:TMP = $testTemp
Start-Transcript -LiteralPath (Join-Path $Stage "$Phase.log") | Out-Null
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class IslandStandardDesktop {
    [DllImport("user32.dll")] public static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint id);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int info, StringBuilder str, int len, out int needed);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr p, int access, out IntPtr h);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr token, int type, out int data, int len, out int required);
    public static int Elevation() {
        IntPtr token;
        if (!OpenProcessToken(GetCurrentProcess(), 8, out token)) return -1;
        try { int info, len; return GetTokenInformation(token, 20, out info, 4, out len) ? info : -1; }
        finally { CloseHandle(token); }
    }
    public static string Name(IntPtr h) {
        var b=new StringBuilder(256);
        int required;
        return h != IntPtr.Zero && GetUserObjectInformation(h, 2, b, b.Capacity * 2, out required) ? b.ToString() : "";
    }
}
'@
  $self = [Security.Principal.WindowsIdentity]::GetCurrent()
  $session = (Get-Process -Id $PID).SessionId
  $elevation = [IslandStandardDesktop]::Elevation()
  $station = [IslandStandardDesktop]::Name([IslandStandardDesktop]::GetProcessWindowStation())
  $desktop = [IslandStandardDesktop]::Name([IslandStandardDesktop]::GetThreadDesktop([IslandStandardDesktop]::GetCurrentThreadId()))
  $inputHandle = [IslandStandardDesktop]::OpenInputDesktop(0, $false, 1)
  $inputDesktopName = [IslandStandardDesktop]::Name($inputHandle)
  if ($inputHandle -ne [IntPtr]::Zero) { [IslandStandardDesktop]::CloseDesktop($inputHandle) | Out-Null }
  $standard = -not ([Security.Principal.WindowsPrincipal]::new($self).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))
  Write-Output ("Preflight tokenElevation=$elevation isStandard=$standard session=$session expectedSession=$ExpectedSession station=$station desktop=$desktop input=$inputDesktopName")
  if ($self.User.Value -ne $ExpectedSid -or $elevation -ne 0 -or !$standard -or $session -ne $ExpectedSession -or $station -ine 'WinSta0' -or $desktop -ine 'Default' -or $inputDesktopName -ine $desktop) { throw 'Independent standard-user interactive WinSta0 input desktop unavailable; did not attempt an install' }
  # CreateProcessWithLogonW starts the genuine user's token, but inherits the
  # parent's USERPROFILE. Verify the loaded profile independently by SID before
  # resolving Windows' own (%USERPROFILE%-relative) Known Folder definitions.
  $profileKey = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\' + $ExpectedSid
  $registeredPath = Get-ItemPropertyValue -LiteralPath $profileKey -Name ProfileImagePath
  $osPath = [Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  if (!$osPath -or !$registeredPath) { throw 'Verified user has no loaded ProfileImagePath' }
  $profileRoot = [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($registeredPath))
  if ((Split-Path $profileRoot -Leaf) -notlike 'IslandQA*' -or [IO.Path]::GetFullPath($osPath) -ine $profileRoot) { throw 'Verified SID profile disagrees with Windows' }
  $hive = [Microsoft.Win32.Registry]::Users.OpenSubKey($ExpectedSid)
  if (!$hive) { throw 'Temporary test user hive was not loaded' }
  $hive.Dispose()

  # Correct only the inherited expansion variable in this child. Do not
  # substitute, mock, or edit the Known Folder registry values.
  $env:USERPROFILE = $profileRoot
  Remove-Item Env:APPDATA,Env:LOCALAPPDATA -ErrorAction SilentlyContinue
  $roam = [Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData, [Environment+SpecialFolderOption]::DoNotVerify)
  $local = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData, [Environment+SpecialFolderOption]::DoNotVerify)
  $ownRoam = [bool]$roam -and [IO.Path]::GetFullPath($roam) -ieq (Join-Path $profileRoot 'AppData\Roaming')
  $ownLocal = [bool]$local -and [IO.Path]::GetFullPath($local) -ieq (Join-Path $profileRoot 'AppData\Local')
  Write-Output "Known Folders from Windows API: ownRoaming=$ownRoam ownLocal=$ownLocal"
  if (!$ownRoam -or !$ownLocal) { throw 'Known Folder targets still do not belong to the verified user; no directories changed' }
  $env:APPDATA = (New-Item -ItemType Directory -Path $roam -Force).FullName
  $env:LOCALAPPDATA = (New-Item -ItemType Directory -Path $local -Force).FullName
  if ($Phase -eq 'Preflight') {
    $form = [Windows.Forms.Form]::new()
    try {
      $form.Text = 'Disposable Dynamic Island user preflight'
      $form.Show()
      [Windows.Forms.Application]::DoEvents()
      if (![IslandStandardDesktop]::IsWindowVisible($form.Handle)) { throw 'Standard user could not show its own visible native window' }
    } finally { $form.Dispose() }
    [IO.File]::WriteAllText((Join-Path $Stage 'preflight.pass'), "interactive standard session $session")
    Write-Output 'Own profile, matching logon session and visible native window verified.'
    exit 0
  }
  if (!(Test-Path -LiteralPath (Join-Path $Stage 'preflight.pass'))) { throw 'Preflight not established' }
  $env:GITHUB_ACTIONS = 'true'
  $env:RUNNER_ENVIRONMENT = 'github-hosted'
  $env:RUNNER_OS = 'Windows'
  $env:RUNNER_TEMP = Join-Path $env:LOCALAPPDATA 'Temp'
  New-Item -ItemType Directory -Path $env:RUNNER_TEMP -Force | Out-Null
  $env:TEMP = $env:RUNNER_TEMP
  $env:TMP = $env:RUNNER_TEMP
  $env:PATH = (Join-Path $Stage 'node') + ';' + $env:PATH
  $env:VERSION = $Version
  $env:ISLAND_QA_EXPECT_SID = $ExpectedSid
  $env:ISLAND_QA_EXPECT_SESSION = $ExpectedSession.ToString()
  $env:ISLAND_QA_TLS_PASSWORD = [IO.File]::ReadAllText((Join-Path $Stage 'localhost.pass'))
  & (Join-Path $Stage 'scripts\verify-signed-inapp-update.ps1')
  if ($LASTEXITCODE) { throw 'Standard user signed-updater validation failed' }
} catch {
  Write-Output ("Scoped fixture failure: {0} at {1}" -f $_.Exception.Message,$_.InvocationInfo.ScriptLineNumber)
  exit 1
} finally {
  Remove-Item Env:ISLAND_QA_TLS_PASSWORD -ErrorAction SilentlyContinue
  Stop-Transcript | Out-Null
}
