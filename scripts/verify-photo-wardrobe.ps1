param(
  [Parameter(Mandatory)][string] $Exe,
  [Parameter(Mandatory)][string] $Fixture,
  [switch] $WithWave
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Hosted Windows runner only'
}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,WindowsBase
Add-Type @'
using System.Runtime.InteropServices;
public static class IslandPhotoQAMouse {
  [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern System.IntPtr GetWindow(System.IntPtr window, uint command);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct GUITHREADINFO {
    public int cbSize, flags;
    public System.IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret;
    public RECT rcCaret;
  }
  [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(System.IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsChild(System.IntPtr parent, System.IntPtr child);
  [DllImport("user32.dll")] public static extern System.IntPtr GetParent(System.IntPtr hwnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint process);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(System.IntPtr window, System.Text.StringBuilder output, int maximum);
  [DllImport("user32.dll")] public static extern System.IntPtr GetLastActivePopup(System.IntPtr window);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr window);
  [DllImport("user32.dll")] public static extern System.IntPtr GetAncestor(System.IntPtr window, uint flags);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern System.IntPtr WindowFromPoint(POINT point);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, System.UIntPtr extra);
}
'@
$exePath = (Resolve-Path -LiteralPath $Exe).Path
$file = (Resolve-Path -LiteralPath $Fixture).Path
$fileStream = [System.IO.File]::OpenRead($file)
$hasher = [System.Security.Cryptography.SHA256]::Create()
try {
  $fixtureHash = [System.BitConverter]::ToString($hasher.ComputeHash($fileStream)).Replace('-', '')
} finally {
  $hasher.Dispose()
  $fileStream.Dispose()
}
if ($fixtureHash -ne '623E4121E3F1F6676B8BFF51884812EE26595347A1812F32307A6985D1A71079') {
  throw 'Photo gate fixture differs from the standalone synthetic portrait'
}
$root = [Windows.Automation.AutomationElement]::RootElement
$desc = [Windows.Automation.TreeScope]::Descendants
$kids = [Windows.Automation.TreeScope]::Children
$all = [Windows.Automation.Condition]::TrueCondition
function Need([scriptblock] $Probe, [string] $What, [int] $Seconds = 25) {
  $until = [DateTime]::UtcNow.AddSeconds($Seconds)
  do {
    try {
      $item = & $Probe
      if ($item) { return $item }
    } catch [Windows.Automation.ElementNotAvailableException] {}
    Start-Sleep -Milliseconds 250
  } while ([DateTime]::UtcNow -lt $until)
  if ($What -eq 'owned native Open dialog') {
    try {
      $active = [IslandPhotoQAMouse]::GetForegroundWindow()
      $entry = [Windows.Automation.AutomationElement]::FromHandle($active)
      $focus = [Windows.Automation.AutomationElement]::FocusedElement
      $windowInventory = @($root.FindAll($kids,$all) | ForEach-Object {
        $native = [IntPtr]$_.Current.NativeWindowHandle
        if ($native -ne [IntPtr]::Zero) {
          $owner = [IslandPhotoQAMouse]::GetAncestor($native,3)
          $sameProcess = $_.Current.ProcessId -eq $wardrobe.Current.ProcessId
          $owned = $owner -eq [IntPtr]$wardrobe.Current.NativeWindowHandle
          if ($sameProcess -or $owned -or $native -eq $active -or $_.Current.ClassName -eq '#32770') {
            [pscustomobject]@{
              windowClass = $_.Current.ClassName
              sameProcess = $sameProcess
              owned = $owned
              foreground = ($native -eq $active)
              hasOpenAction = [bool](FindUI $_ 'Open' $button)
              hasFileNameEdit = [bool]($_.FindFirst($desc, [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,'1148')))
            }
          }
        }
      })
      $activeOwnerChain = @()
      $current = $active
      $wardrobeHwnd = [IntPtr]$wardrobe.Current.NativeWindowHandle
      for ($depth=0; $current -ne [IntPtr]::Zero -and $depth -lt 8; $depth++) {
        $classBuffer = [Text.StringBuilder]::new(128)
        $null = [IslandPhotoQAMouse]::GetClassName($current, $classBuffer, 128)
        [uint32]$processId = 0
        $null = [IslandPhotoQAMouse]::GetWindowThreadProcessId($current, [ref]$processId)
        $ax = [Windows.Automation.AutomationElement]::FromHandle($current)
        $roles = @()
        if ($ax) {
          $roles = @($ax.FindAll($desc,$all) | Where-Object {
            $_.Current.AutomationId -in @('1','2','1148') -or
            $_.Current.Name -in @('Open','File name:','Cancel','Choose a photo')
          } | Select-Object -First 16 | ForEach-Object {
            [pscustomobject]@{
              role = $_.Current.ControlType.ProgrammaticName
              pickerId = $_.Current.AutomationId -in @('1','2','1148')
              open = ($_.Current.Name -eq 'Open')
              visible = !$_.Current.IsOffscreen
            }
          })
        }
        $activeOwnerChain += [pscustomobject]@{
          windowClass = $classBuffer.ToString()
          exactWardrobe = $current -eq $wardrobeHwnd
          wardrobeProcess = $processId -eq $wardrobe.Current.ProcessId
          lastWardrobePopup = $current -eq [IslandPhotoQAMouse]::GetLastActivePopup($wardrobeHwnd)
          pickerSemantics = $roles
        }
        $current = [IslandPhotoQAMouse]::GetWindow($current,4)
      }
      Write-Host ("Native picker verified owner chain diagnostics: " + (ConvertTo-Json -InputObject $activeOwnerChain -Depth 6 -Compress))
      $diagnostics = [pscustomobject]@{
        activeClass = $entry.Current.ClassName
        focusType = $focus.Current.ControlType.ProgrammaticName
        focusInWardrobeProcess = ($focus.Current.ProcessId -eq $wardrobe.Current.ProcessId)
        editorStillPresent = [bool](FindUI $wardrobe 'Use as desktop pet' $button)
        chooserActivation = $script:photoChooserActivation
        windows = $windowInventory
      }
      Write-Host ("Native picker inventory: " + ($diagnostics | ConvertTo-Json -Depth 4 -Compress))
    } catch { Write-Host ("Native picker inventory failed: " + $_.Exception.GetType().Name) }
  }
  throw "Missing native photo wardrobe UI: $What"
}
function OwnedWindows {
  $ownerIds = @(Get-Process -Name Coopanion -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exePath } | Select-Object -ExpandProperty Id)
  @($root.FindAll($kids, $all) | Where-Object { $_.Current.ProcessId -in $ownerIds })
}
function FindUI($Window, [string] $Name, $ControlType = $null) {
  $c = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $Name)
  if ($ControlType) {
    $t = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, $ControlType)
    $c = [Windows.Automation.AndCondition]::new($c, $t)
  }
  $Window.FindFirst($desc, $c)
}
function Press($Item) {
  $pattern = $null
  if ($Item.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref] $pattern)) {
    $pattern.Invoke()
    return
  }
  $Item.SetFocus()
  $focused = [Windows.Automation.AutomationElement]::FocusedElement
  if (!$focused -or !$focused.Equals($Item)) { throw 'Cannot safely send Enter to the focused wardrobe control' }
  [Windows.Forms.SendKeys]::SendWait('{ENTER}')
}
$button = [Windows.Automation.ControlType]::Button
$wardrobe = Need { OwnedWindows | Where-Object { FindUI $_ 'Photo Pet' $button } | Select-Object -First 1 } 'managed Cortico wardrobe'
Press (FindUI $wardrobe 'Photo Pet' $button)
function SelectPhoto([string] $Label, [string] $Path) {
  $chooser = Need {
    # Confirm the actual photo editor, not the underlying wardrobe.
    if (!(FindUI $wardrobe 'Use as desktop pet' $button)) { return }
    $slot = ($Label -split [char]0x00B7)[-1].Trim()
    if (!(FindUI $wardrobe $slot)) { return }
    $labelCondition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, 'Choose a photo')
    $labels = @($wardrobe.FindAll($desc, $labelCondition) | Where-Object {
      !$_.Current.IsOffscreen -and !$_.Current.BoundingRectangle.IsEmpty -and $_.Current.BoundingRectangle.Width -gt 8 -and $_.Current.BoundingRectangle.Height -gt 8
    })
    if ($labels.Count -eq 1) { return $labels[0] }
  } ("visible native photo chooser: " + $Label)
  $wardrobeHandle = [IntPtr]$wardrobe.Current.NativeWindowHandle
  $null = [IslandPhotoQAMouse]::SetForegroundWindow($wardrobeHandle)
  $null = Need { [IslandPhotoQAMouse]::GetForegroundWindow() -eq $wardrobeHandle } 'wardrobe foreground before photo chooser'
  # The real label, not Chromium's clipped hidden input, is the user's click target.
  $script:photoChooserActivation = 'visible-label-mouse'
  $rect = $chooser.Current.BoundingRectangle
  $x = [int]($rect.Left + $rect.Width / 2)
  $y = [int]($rect.Top + $rect.Height / 2)
  $point = New-Object 'IslandPhotoQAMouse+POINT'
  $point.X = $x
  $point.Y = $y
  $hit = [IslandPhotoQAMouse]::WindowFromPoint($point)
  if ($hit -eq [IntPtr]::Zero -or [IslandPhotoQAMouse]::GetAncestor($hit, 2) -ne $wardrobeHandle -or
      [IslandPhotoQAMouse]::GetForegroundWindow() -ne $wardrobeHandle) {
    throw 'Visible native photo chooser is not in the foreground wardrobe'
  }
  if (![IslandPhotoQAMouse]::SetCursorPos($x,$y)) { throw 'Cannot position cursor on visible photo chooser' }
  [IslandPhotoQAMouse]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
  [IslandPhotoQAMouse]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
  $id = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, '1148')
  $okId = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, '1')
  $pickerInfo = Need {
    $active = [IslandPhotoQAMouse]::GetForegroundWindow()
    if ($active -eq [IntPtr]::Zero) { return }
    $entry = [Windows.Automation.AutomationElement]::FromHandle($active)
    if (!$entry -or $entry.Current.ClassName -ne '#32770') { return }
    $owned = [IslandPhotoQAMouse]::GetLastActivePopup($wardrobeHandle) -eq $active
    $currentOwner = $active
    for ($depth=0; !$owned -and $depth -lt 8; $depth++) {
      $currentOwner = [IslandPhotoQAMouse]::GetWindow($currentOwner,4)
      if ($currentOwner -eq [IntPtr]::Zero) { break }
      $owned = $currentOwner -eq $wardrobeHandle
    }
    if (!$owned) { return }
    $edit = $entry.FindFirst($desc,$id)
    $open = $entry.FindFirst($desc,$okId)
    if (!$open) { $open = FindUI $entry 'Open' }
    if ($edit -and $open) { return [pscustomobject]@{ Hwnd=$active; Edit=$edit } }
  } 'owned native Open dialog'
  $pickerHandle = $pickerInfo.Hwnd
  $edit = $pickerInfo.Edit
  Write-Host 'Verified native foreground picker belongs to exact managed wardrobe by Win32 owner or working popup'
  if ($Path -notmatch '^[A-Za-z]:\\[A-Za-z0-9 ._\\-]+$') { throw 'Unexpected synthetic fixture path for the keyboard test' }
  if ([IslandPhotoQAMouse]::GetForegroundWindow() -ne $pickerHandle) { throw 'Native picker lost foreground before Alt+N' }
  [Windows.Forms.SendKeys]::SendWait('%n')
  $hasFilenameFocus = {
    if ([IslandPhotoQAMouse]::GetForegroundWindow() -ne $pickerHandle) { return $false }
    [uint32]$dialogProcess = 0
    $thread = [IslandPhotoQAMouse]::GetWindowThreadProcessId($pickerHandle, [ref]$dialogProcess)
    $info = New-Object 'IslandPhotoQAMouse+GUITHREADINFO'
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (!$thread -or ![IslandPhotoQAMouse]::GetGUIThreadInfo($thread,[ref]$info) -or
        $info.hwndFocus -eq [IntPtr]::Zero -or ![IslandPhotoQAMouse]::IsChild($pickerHandle,$info.hwndFocus)) { return $false }
    $class = [Text.StringBuilder]::new(80)
    $null = [IslandPhotoQAMouse]::GetClassName($info.hwndFocus,$class,80)
    if ($class.ToString() -ne 'Edit') { return $false }
    $child = $info.hwndFocus
    for ($depth=0; $depth -lt 5 -and [IslandPhotoQAMouse]::IsChild($pickerHandle,$child); $depth++) {
      if ([IslandPhotoQAMouse]::GetDlgCtrlID($child) -eq 1148) { return $true }
      $child = [IslandPhotoQAMouse]::GetParent($child)
    }
    return $false
  }
  $null = Need $hasFilenameFocus 'owned native filename field focus after Alt+N'
  [Windows.Forms.SendKeys]::SendWait('^a')
  if (!(& $hasFilenameFocus)) { throw 'Native picker filename field lost focus before typing' }
  [Windows.Forms.SendKeys]::SendWait($Path)
  if (!(& $hasFilenameFocus)) { throw 'Native picker filename field lost focus before Enter' }
  [Windows.Forms.SendKeys]::SendWait('{ENTER}')
  Write-Host 'Submitted pinned synthetic path using the exact owned native filename field'
  $null = Need { [IslandPhotoQAMouse]::GetForegroundWindow() -ne $pickerHandle } 'native chooser closed'
  $null = Need { FindUI $wardrobe 'Cutout ready. Drag to adjust it' } 'local automatic cutout success' 70
}
$dot = ' ' + [char]0x00B7 + ' '
SelectPhoto ('Choose a photo' + $dot + 'Default photo') $file
if ($WithWave) {
  Add-Type -AssemblyName System.Drawing
  $variant = Join-Path $env:RUNNER_TEMP ('island-photo-wave-' + [guid]::NewGuid().Guid + '.png')
  try {
    $src = [System.Drawing.Bitmap]::new($file)
    try {
      $b = [System.Drawing.Bitmap]::new($src.Width, $src.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
      try {
        $g = [System.Drawing.Graphics]::FromImage($b)
        try { $g.DrawImageUnscaled($src, 0, 0) } finally { $g.Dispose() }
        $b.RotateFlip([System.Drawing.RotateFlipType]::RotateNoneFlipX)
        for ($y=0; $y -lt $b.Height; $y++) {
          for ($x=0; $x -lt $b.Width; $x++) {
            $c = $b.GetPixel($x,$y)
            $b.SetPixel($x,$y,[System.Drawing.Color]::FromArgb($c.A,[int]($c.R * 0.8),$c.G,[Math]::Min(255,$c.B + 35)))
          }
        }
        $b.Save($variant,[System.Drawing.Imaging.ImageFormat]::Png)
      } finally { $b.Dispose() }
    } finally { $src.Dispose() }
    Press (Need { FindUI $wardrobe 'Choose separate photos for actions' } 'action photo disclosure')
    $group = Need { FindUI $wardrobe 'Choose separate photos for actions' ([Windows.Automation.ControlType]::Group) } 'action photo slots'
    Press (Need { FindUI $group 'Wave' $button } 'Wave photo slot')
    SelectPhoto ('Choose a photo' + $dot + 'Wave') $variant
  } finally {
    [System.IO.File]::Delete($variant)
  }
}
Press (Need { FindUI $wardrobe 'Use as desktop pet' $button } 'Apply button')
Write-Output 'Used actual managed wardrobe, native chooser and local automatic cutout'
