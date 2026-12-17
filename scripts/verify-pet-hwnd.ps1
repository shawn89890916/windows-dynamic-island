if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Only hosted QA' }
$path = Join-Path $env:LOCALAPPDATA 'com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe'
$hosts = @(Get-CimInstance Win32_Process -Filter "Name='Coopanion.exe'" | Where-Object { $_.ExecutablePath -eq $path -and $_.CommandLine -match '--pet-host' })
if ($hosts.Count -ne 1) { throw 'Expected one isolated native pet process' }
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PetWindow {
  public delegate bool Callback(IntPtr h, IntPtr extra);
  [DllImport("user32.dll")] static extern bool EnumWindows(Callback action, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint owner);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect rect);
  struct Rect {public int x, y, right, bottom;}
  public static bool Visible(uint process) {
    bool found = false;
    EnumWindows(delegate(IntPtr h, IntPtr data) {
      uint pid; Rect r;
      GetWindowThreadProcessId(h, out pid);
      if (pid == process && IsWindowVisible(h) && GetWindowRect(h, out r) && r.right-r.x>8 && r.bottom-r.y>8 && r.right>0 && r.bottom>0) found = true;
      return !found;
    }, IntPtr.Zero);
    return found;
  }
}
'@
if (![PetWindow]::Visible($hosts[0].ProcessId)) { throw 'No visible pet surface' }
Write-Output 'Verified visible native pet surface'
