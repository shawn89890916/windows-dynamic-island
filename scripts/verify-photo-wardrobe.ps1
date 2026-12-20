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
  if ($Item.Current.Name -in @('Choose separate photos for actions','Wave','Use as desktop pet')) {
    $expand = $null
    if ($Item.Current.Name -ne 'Wave' -and $Item.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$expand)) {
      $expand.Expand()
      return
    }
    $target = [IntPtr]$wardrobe.Current.NativeWindowHandle
    $null = [IslandPhotoQAMouse]::SetForegroundWindow($target)
    $scroll = $null
    if ($Item.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)) { $scroll.ScrollIntoView() }
    Start-Sleep -Milliseconds 500
    $r = $Item.Current.BoundingRectangle
    $pt = New-Object 'IslandPhotoQAMouse+POINT'
    $pt.X = [int]($r.Left + $r.Width/2)
    $pt.Y = [int]($r.Top + [Math]::Min(12.0,$r.Height/2))
    if ($r.IsEmpty -or $Item.Current.IsOffscreen -or [IslandPhotoQAMouse]::GetForegroundWindow() -ne $target -or [IslandPhotoQAMouse]::GetAncestor([IslandPhotoQAMouse]::WindowFromPoint($pt),2) -ne $target) { throw ('Outside wardrobe: ' + $Item.Current.Name) }
    if (![IslandPhotoQAMouse]::SetCursorPos($pt.X,$pt.Y)) { throw 'Cannot position disclosure' }
    [IslandPhotoQAMouse]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
    [IslandPhotoQAMouse]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
    return
  }
  $Item.SetFocus()
  $focused = [Windows.Automation.AutomationElement]::FocusedElement
  if (!$focused -or !$focused.Equals($Item)) { throw ('Cannot safely activate ' + $Item.Current.Name) }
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
    if ($labels.Count -eq 1) {
      $scroll = $null
      if ($labels[0].TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)) { $scroll.ScrollIntoView() }
      return $labels[0]
    }
  } ("visible native photo chooser: " + $Label)
  $wardrobeHandle = [IntPtr]$wardrobe.Current.NativeWindowHandle
  $null = [IslandPhotoQAMouse]::SetForegroundWindow($wardrobeHandle)
  $null = Need { [IslandPhotoQAMouse]::GetForegroundWindow() -eq $wardrobeHandle } 'wardrobe foreground before photo chooser'
  # The real label, not Chromium's clipped hidden input, is the user's click target.
  $script:photoChooserActivation = 'visible-label-mouse'
  Start-Sleep -Milliseconds 650
  $null = Need {
    $null = [IslandPhotoQAMouse]::SetForegroundWindow($wardrobeHandle)
    $probe = $chooser.Current.BoundingRectangle
    $pos = New-Object 'IslandPhotoQAMouse+POINT'
    $pos.X = [int]($probe.Left + $probe.Width/2)
    $pos.Y = [int]($probe.Top + $probe.Height/2)
    $hwnd = [IslandPhotoQAMouse]::WindowFromPoint($pos)
    [IslandPhotoQAMouse]::GetAncestor($hwnd,2) -eq $wardrobeHandle -and [IslandPhotoQAMouse]::GetForegroundWindow() -eq $wardrobeHandle
  } 'stable wardrobe target'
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
  $okButton = [Windows.Automation.AndCondition]::new($okId, [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, $button))
  $script:reportedDialog = $false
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
    if (!$script:reportedDialog) {
      $script:reportedDialog = $true
      [Console]::Error.WriteLine(('Picker {0} owned={1} sameEXE={2} process={3}' -f $entry.Current.Name,$owned,((Get-Process -Id $entry.Current.ProcessId).Path -eq $exePath),(Get-Process -Id $entry.Current.ProcessId).ProcessName))
    }
    if (!$owned -or $entry.Current.Name -ne 'Open' -or (Get-Process -Id $entry.Current.ProcessId).Path -ne $exePath) { return }
    return [pscustomobject]@{ Hwnd=$active }
  } 'owned native Open dialog'
  $pickerHandle = $pickerInfo.Hwnd
  Start-Sleep -Milliseconds 1200
  function ConfirmPicker {
    if ([IslandPhotoQAMouse]::GetForegroundWindow() -ne $pickerHandle) { throw 'Native picker lost foreground' }
    $dialog = [Windows.Automation.AutomationElement]::FromHandle($pickerHandle)
    if ((Get-Process -Id $dialog.Current.ProcessId).Path -ne $exePath -or $dialog.Current.Name -ne 'Open') { throw 'Native picker identity changed' }
  }
  ConfirmPicker
  [Windows.Forms.SendKeys]::SendWait('%n')
  Start-Sleep -Milliseconds 300
  ConfirmPicker
  [Windows.Forms.Clipboard]::SetText($Path)
  [Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 350
  ConfirmPicker
  [Windows.Forms.SendKeys]::SendWait('{ENTER}')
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
