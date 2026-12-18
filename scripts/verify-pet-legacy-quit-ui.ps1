param([Parameter(Mandatory = $true)][ValidatePattern('^\d+:\d+$')][string]$Expected, [Parameter(Mandatory = $true)][string]$AnchorPath)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or $env:ISLAND_QA_LEGACY_GUI_QUIT -ne 'true') {
  throw 'Disposable hosted Windows and explicit fixture opt-in required'
}
$path = Join-Path $env:LOCALAPPDATA 'com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe'
$pinned = 'dcacf72dd3cf8451c08f8cc4db9db69dc9cf9679de6ec688e94e3ba7726047e8'
$stream = [IO.File]::OpenRead($path)
$algorithm = [Security.Cryptography.SHA256]::Create()
try {
  $actual = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
} finally {
  $stream.Dispose()
  $algorithm.Dispose()
}
if ($actual -ne $pinned) { throw 'Wrong managed runtime executable' }
$parts = $Expected -split ':'
$oldPid = [uint32]$parts[0]
$userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
function Confirm-OwnedFixture {
  $row = Get-CimInstance Win32_Process -Filter "ProcessId=$oldPid"
  if (!$row -or $row.ExecutablePath -ne $path -or $row.CreationDate.ToFileTimeUtc().ToString() -ne $parts[1] -or
      $row.CommandLine -notmatch '(?:^|\s)--pet-host(?:\s|$)' -or
      $row.SessionId -ne (Get-Process -Id $PID).SessionId -or
      (Invoke-CimMethod -InputObject $row -MethodName GetOwnerSid).Sid -ne $userSid) {
    throw 'Managed fixture process identity, owning user, or session changed'
  }
}
Confirm-OwnedFixture
Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Utility/Microsoft.PowerShell.Utility.psd1')
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class VerifiedPetGui {
  public delegate bool Callback(IntPtr h, IntPtr extra);
  [StructLayout(LayoutKind.Sequential)] public struct Rect {public int x, y, right, bottom;}
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x,y; public Point(int a,int b){x=a;y=b;} }
  [DllImport("user32.dll")] static extern bool EnumWindows(Callback action, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint owner);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags,uint x,uint y,uint data,UIntPtr extra);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect rect);
  public static void Dpi(){SetProcessDpiAwarenessContext(new IntPtr(-4));}
  public static IntPtr[] Visible(uint process) {
    List<IntPtr> handles = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr data) {
      uint pid; Rect r;
      GetWindowThreadProcessId(h, out pid);
      if (pid == process && IsWindowVisible(h) && GetWindowRect(h, out r) && r.right-r.x>20 && r.bottom-r.y>20) handles.Add(h);
      return true;
    }, IntPtr.Zero);
    return handles.ToArray();
  }
  public static void Move(int x,int y){SetCursorPos(x,y);}
  public static bool IsOwner(IntPtr hwnd,uint process) {
    uint pid; GetWindowThreadProcessId(hwnd,out pid); return pid==process;
  }
  public static bool LeftClickVerified(uint process,int x,int y) {
    if(!IsOwner(WindowFromPoint(new Point(x,y)),process)) return false;
    mouse_event(0x0002,0,0,0,UIntPtr.Zero);
    mouse_event(0x0004,0,0,0,UIntPtr.Zero);
    return true;
  }
  public static bool RightClickVerified(uint process,int x,int y){
    var hwnd=WindowFromPoint(new Point(x,y)); uint pid;
    GetWindowThreadProcessId(hwnd,out pid);
    if(pid!=process) return false;
    mouse_event(0x0008,0,0,0,UIntPtr.Zero);
    mouse_event(0x0010,0,0,0,UIntPtr.Zero);
    return true;
  }
}
'@
[VerifiedPetGui]::Dpi()
$handles = @([VerifiedPetGui]::Visible($oldPid))
if ($handles.Count -ne 1) { throw "Expected one verified visible Pet window, found $($handles.Count)" }
$h = $handles[0]
$rect = New-Object 'VerifiedPetGui+Rect'
if (![VerifiedPetGui]::GetWindowRect($h,[ref]$rect)) { throw 'Legacy fixture window disappeared' }
$buttonCondition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
function Find-VisibleButtons([string[]]$names) {
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
  @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$buttonCondition) | Where-Object {
    $_.Current.ProcessId -eq $oldPid -and $_.Current.Name -in $names -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen
  })
}
$buttonNames = @('Quit app','退出应用','結束應用程式')
$cancelNames = @('Cancel','取消')
$ready = $false
$anchor = [IO.File]::ReadAllText($AnchorPath) | ConvertFrom-Json
$points = @(
  foreach ($scale in (@([double]$anchor.dpr, 1.0) | Select-Object -Unique)) {
    foreach ($yf in @(0.45,0.60,0.78,0.30)) {
      foreach ($xf in @(0.50,0.40,0.60)) {
        @{x=[int](($anchor.x+$anchor.w*$xf)*$scale);y=[int](($anchor.y+$anchor.h*$yf)*$scale)}
      }
    }
  }
  foreach ($yf in @(0.03,0.05,0.08,0.12,0.53,0.72,0.86,0.93,0.97)) {
    foreach ($xf in @(0.50,0.56,0.44,0.60,0.40,0.65,0.70,0.35)) {
      @{x=[int]($rect.x + ($rect.right-$rect.x)*$xf);y=[int]($rect.y + ($rect.bottom-$rect.y)*$yf)}
    }
  }
)
$nativeHits = 0
foreach ($point in $points) {
  Confirm-OwnedFixture
  [VerifiedPetGui]::Move($point.x,$point.y)
  Start-Sleep -Milliseconds 125
  if (![VerifiedPetGui]::RightClickVerified($oldPid,$point.x,$point.y)) { continue }
  $nativeHits++
  Start-Sleep -Milliseconds 350
  $buttons = @(Find-VisibleButtons $buttonNames)
  if ($buttons.Count -gt 1) { throw 'Ambiguous Quit controls' }
  if ($buttons.Count -eq 1) { $ready = $true; break }
}
function Invoke-OwnedTray {
  # An old renderer is Core's child; Core is the tray launcher's child. Accept
  # only the pin, OS session/owner, creation order, and original Island PID
  # from this fixture. Never invoke "Quit" on the taskbar or another vendor app.
  Confirm-OwnedFixture
  $renderer = Get-CimInstance Win32_Process -Filter "ProcessId=$oldPid"
  $core = Get-CimInstance Win32_Process -Filter "ProcessId=$($renderer.ParentProcessId)"
  $launcher = if ($core) { Get-CimInstance Win32_Process -Filter "ProcessId=$($core.ParentProcessId)" }
  if (!$core -or !$launcher -or $core.CommandLine.Replace([char]92,[char]47) -notmatch '/core/boot[.]ts(?:["\s]|$)' -or
      $launcher.ParentProcessId -ne $anchor.oldIslandPid -or $launcher.CommandLine -match '(?:--pet-host|--type=|boot[.]ts)') {
    throw 'No verified legacy outer launcher in the original fixture process tree'
  }
  foreach ($p in @($core,$launcher)) {
    if ($p.ExecutablePath -ne $path -or $p.SessionId -ne $renderer.SessionId -or (Invoke-CimMethod -InputObject $p -MethodName GetOwnerSid).Sid -ne $userSid) {
      throw 'Unverified launcher owner or path'
    }
  }
  if ($launcher.CreationDate -gt $core.CreationDate -or $core.CreationDate -gt $renderer.CreationDate) { throw 'Invalid process chronology' }
  $shells = @(Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" | Where-Object {
    $_.SessionId -eq $renderer.SessionId -and (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid -eq $userSid
  })
  if ($shells.Count -ne 1) { throw 'No unique same-user Explorer tray' }
  $shellPid = [uint32]$shells[0].ProcessId
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $trueCondition = [System.Windows.Automation.Condition]::TrueCondition
  function Find-TrayNode([string[]]$names) {
    $trays = @($root.FindAll([System.Windows.Automation.TreeScope]::Children,$trueCondition) | Where-Object {
      $_.Current.ProcessId -eq $shellPid -and $_.Current.ClassName -in @('Shell_TrayWnd','NotifyIconOverflowWindow','TopLevelWindowForOverflowXamlIsland')
    })
    @($trays | ForEach-Object { $_.FindAll([System.Windows.Automation.TreeScope]::Descendants,$trueCondition) } | Where-Object {
      $_.Current.ProcessId -eq $shellPid -and $_.Current.Name -in $names -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen
    })
  }
  $icons = @(Find-TrayNode @('Coopanion'))
  if (!$icons.Count) {
    $overflow = @(Find-TrayNode @('Show hidden icons','显示隐藏的图标','顯示隱藏的圖示'))
    if ($overflow.Count -ne 1) { throw 'Verified Explorer did not expose a unique overflow control' }
    $point = $overflow[0].GetClickablePoint()
    [VerifiedPetGui]::Move([int]$point.X,[int]$point.Y)
    if (![VerifiedPetGui]::LeftClickVerified($shellPid,[int]$point.X,[int]$point.Y)) { throw 'Overflow control ownership changed' }
    Start-Sleep -Milliseconds 700
    $icons = @(Find-TrayNode @('Coopanion'))
  }
  if ($icons.Count -ne 1) { throw 'No unique visible Coopanion tray icon in the fixture shell' }
  $point = $icons[0].GetClickablePoint()
  [VerifiedPetGui]::Move([int]$point.X,[int]$point.Y)
  if (![VerifiedPetGui]::RightClickVerified($shellPid,[int]$point.X,[int]$point.Y)) { throw 'Tray target changed' }
  $choices = @()
  foreach ($try in 1..12) {
    Start-Sleep -Milliseconds 250
    $menus = @($root.FindAll([System.Windows.Automation.TreeScope]::Children,$trueCondition) | Where-Object {
      $_.Current.ProcessId -eq $launcher.ProcessId -and $_.Current.ClassName -eq '#32768' -and !$_.Current.IsOffscreen
    })
    $choices = @($menus | ForEach-Object { $_.FindAll([System.Windows.Automation.TreeScope]::Descendants,$trueCondition) } | Where-Object {
      $_.Current.ProcessId -eq $launcher.ProcessId -and $_.Current.Name -in @('Quit','退出','結束') -and
      $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::MenuItem -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen
    })
    if ($choices.Count -gt 0) { break }
  }
  if ($choices.Count -ne 1) { throw 'The positively identified old launcher did not expose a unique native Quit menu item' }
  Confirm-OwnedFixture
  $still = Get-CimInstance Win32_Process -Filter "ProcessId=$($launcher.ProcessId)"
  if (!$still -or $still.CreationDate -ne $launcher.CreationDate -or $still.ExecutablePath -ne $path) { throw 'Tray launcher identity changed' }
  Write-Output 'Verified old launcher own native tray Quit menu item'
  $pattern = $choices[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  ([System.Windows.Automation.InvokePattern]$pattern).Invoke()
}
if (!$ready) {
  Write-Output "In-pet Quit not visible after $nativeHits verified client clicks; try original launcher tray."
  Invoke-OwnedTray
}
function Invoke-VerifiedButton([string[]]$names) {
  Confirm-OwnedFixture
  $buttons = @(Find-VisibleButtons $names)
  if ($buttons.Count -ne 1) { throw "Expected exactly one visible control: $($names[0])" }
  $pattern = $buttons[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  ([System.Windows.Automation.InvokePattern]$pattern).Invoke()
}
if ($ready) {
  Invoke-VerifiedButton $buttonNames
  Start-Sleep -Milliseconds 450
  if (@(Find-VisibleButtons $cancelNames).Count -ne 1) { throw 'The pet did not visibly offer its Quit confirmation' }
  Write-Output 'Verified old managed pet own Quit confirmation is present'
  Invoke-VerifiedButton $buttonNames
}
$deadline = [DateTime]::UtcNow.AddSeconds(30)
while ([DateTime]::UtcNow -lt $deadline) {
  $old = Get-CimInstance Win32_Process -Filter "ProcessId=$oldPid"
  if (!$old) { Write-Output 'Verified original managed renderer left after its own GUI Quit'; exit 0 }
  if ($old.CreationDate.ToFileTimeUtc().ToString() -ne $parts[1]) { throw 'Unexpected PID reuse' }
  Start-Sleep -Milliseconds 400
}
throw 'Old pet did not leave after its own confirmed GUI Quit'
