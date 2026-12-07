# Test-only Win32 input driver for the isolated Windows acceptance runner.
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class IslandTestInput {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern uint GetGuiResources(IntPtr process, uint flags);
    [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr info);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr info);
}
"@
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Smart Avoidance test controls'
$form.StartPosition = 'Manual'
$form.FormBorderStyle = 'None'
$form.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.BackColor = 'DarkSlateBlue'
$script:clicks = 0
$form.Add_MouseDown({ $script:clicks++ })
$form.Show()
[System.Windows.Forms.Application]::DoEvents()
[Console]::WriteLine('READY')
$reader = [Console]::In
$line = $reader.ReadLineAsync()
while ($true) {
    [System.Windows.Forms.Application]::DoEvents()
    if (!$line.IsCompleted) { Start-Sleep -Milliseconds 8; continue }
    if ($null -eq $line.Result) { break }
    $command = ConvertFrom-Json $line.Result
    try {
        $result = $null
        switch ($command.op) {
            move {
                foreach ($p in $command.points) {
                    $null = [IslandTestInput]::SetCursorPos($p.x, $p.y)
                    Start-Sleep -Milliseconds $p.ms
                    [System.Windows.Forms.Application]::DoEvents()
                }
            }
            button {
                [IslandTestInput]::mouse_event($(if ($command.down) { 2 } else { 4 }), 0, 0, 0, [UIntPtr]::Zero)
                Start-Sleep -Milliseconds 45
                [System.Windows.Forms.Application]::DoEvents()
            }
            key {
                foreach ($key in $command.keys) {
                    [IslandTestInput]::keybd_event($key, 0, $(if ($command.down) { 0 } else { 2 }), [UIntPtr]::Zero)
                    Start-Sleep -Milliseconds 35
                }
            }
            focus {
                $form.Activate()
                $null = [IslandTestInput]::SetForegroundWindow($form.Handle)
                $result = [IslandTestInput]::GetForegroundWindow() -eq $form.Handle
            }
            fullscreen {
                $display = [System.Windows.Forms.Screen]::PrimaryScreen
                $form.Bounds = if ($command.active) { $display.Bounds } else { $display.WorkingArea }
                $form.Activate()
            }
            clicks { $result = $script:clicks }
            screen {
                $result = @{ x=$form.Left; y=$form.Top; width=$form.Width; height=$form.Height }
            }
            metrics {
                $process = Get-Process -Id $command.pid
                $result = @{
                    cpu=$process.TotalProcessorTime.TotalMilliseconds
                    memory=$process.WorkingSet64
                    threads=$process.Threads.Count
                    handles=$process.HandleCount
                    user=[IslandTestInput]::GetGuiResources($process.Handle, 1)
                    gdi=[IslandTestInput]::GetGuiResources($process.Handle, 0)
                }
            }
            default { throw 'Unknown command' }
        }
        [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{ value=$result }))
    } catch {
        [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{ error=$_.Exception.Message }))
    }
    $line = $reader.ReadLineAsync()
}
$form.Dispose()
