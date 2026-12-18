param(
  [Parameter(Mandatory)][string] $Exe,
  [Parameter(Mandatory)][string] $Fixture
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Hosted Windows runner only'
}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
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
$chooser = Need { FindUI $wardrobe ('Choose a photo '+[char]0x00B7+' Default photo') } 'default photo chooser'
Press $chooser
$picker = Need { OwnedWindows | Where-Object { $_.Current.ClassName -eq '#32770' -and (FindUI $_ 'Open' $button) } | Select-Object -First 1 } 'owned native Open dialog'
$id = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, '1148')
$edit = $picker.FindFirst($desc, $id)
$value = $null
if (!$edit -or !$edit.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref] $value)) {
  throw 'Native filename input inaccessible'
}
$value.SetValue($file)
Press (FindUI $picker 'Open' $button)
$null = Need { FindUI $wardrobe 'Cutout ready. Drag to adjust it' } 'local automatic cutout success' 70
Press (Need { FindUI $wardrobe 'Use as desktop pet' $button } 'Apply button')
Write-Output 'Used actual managed wardrobe, native chooser and local automatic cutout'
