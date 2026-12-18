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
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(System.IntPtr hwnd, ref RECT rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(System.IntPtr hwnd, System.IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern System.IntPtr GetWindow(System.IntPtr window, uint command);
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
  if (!$env:ISLAND_QA_PICKER_SCREENSHOT) { throw 'Evidence-only run needs exact temporary output path' }
  if ($Path -ne $file) { throw 'Evidence-only run permits no action photo or native file submission' }
  $popup = Need {
    $active = [IslandPhotoQAMouse]::GetForegroundWindow()
    if ($active -eq [IntPtr]::Zero) { return }
    $entry = [Windows.Automation.AutomationElement]::FromHandle($active)
    if (!$entry -or $entry.Current.ClassName -ne '#32770') { return }
    $ownerMatch = $false
    $owner = $active
    for($depth=0; $depth -lt 8; $depth++){
      $owner = [IslandPhotoQAMouse]::GetWindow($owner,4)
      if ($owner -eq [IntPtr]::Zero) { break }
      if ($owner -eq $wardrobeHandle) { $ownerMatch=$true; break }
    }
    if ($ownerMatch -and [IslandPhotoQAMouse]::GetLastActivePopup($wardrobeHandle) -eq $active) { return $active }
  } 'owned native Open dialog'
  Add-Type -AssemblyName System.Drawing
  $bounds = New-Object 'IslandPhotoQAMouse+RECT'
  if (![IslandPhotoQAMouse]::GetWindowRect($popup,[ref]$bounds)) { throw 'Cannot determine exact HWND bounds' }
  $width=$bounds.right-$bounds.left; $height=$bounds.bottom-$bounds.top
  if ($width -lt 240 -or $height -lt 160 -or $width -gt 1800 -or $height -gt 1400) { throw 'Invalid bounded picker size' }
  $out=[System.IO.Path]::GetFullPath($env:ISLAND_QA_PICKER_SCREENSHOT)
  $expected=Join-Path $env:RUNNER_TEMP 'island-native-picker-evidence.png'
  if ($out -ne $expected -or [System.IO.File]::Exists($out)) { throw 'Unsafe temporary screenshot destination' }
  $image = [System.Drawing.Bitmap]::new($width,$height)
  try {
    $g=[System.Drawing.Graphics]::FromImage($image)
    try {
      $dc=$g.GetHdc()
      try {
        if ([IslandPhotoQAMouse]::GetForegroundWindow() -ne $popup -or
            [IslandPhotoQAMouse]::GetLastActivePopup($wardrobeHandle) -ne $popup) { throw 'Exact owned picker lost foreground' }
        if (![IslandPhotoQAMouse]::PrintWindow($popup,$dc,2)) { throw 'Exact HWND rendering was unavailable' }
      } finally {$g.ReleaseHdc($dc)}
    } finally {$g.Dispose()}
    $samples=@()
    for($row=1; $row -lt 8; $row++) { for($col=1; $col -lt 8; $col++) {
      $samples+=$image.GetPixel([int]($width*$col/8),[int]($height*$row/8)).ToArgb()
    }}
    if ((@($samples | Select-Object -Unique)).Count -lt 4) { throw 'Exact window screenshot is blank' }
    if ([IslandPhotoQAMouse]::GetForegroundWindow() -ne $popup -or
        [IslandPhotoQAMouse]::GetLastActivePopup($wardrobeHandle) -ne $popup) { throw 'Owned picker lost foreground after capture' }
    $image.Save($out,[System.Drawing.Imaging.ImageFormat]::Png)
    [System.IO.File]::WriteAllText($out+'.receipt', "exact-ac36e26-owned-native-window:${width}x${height}:no-file-submitted")
    throw 'Evidence only: captured exact native picker; no file selected'
  } finally {$image.Dispose()}
}
SelectPhoto ('Choose a photo ' + [char]0x00B7 + ' Default photo') $file
