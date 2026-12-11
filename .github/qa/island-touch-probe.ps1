param(
    [Parameter(Mandatory)] [ValidateSet('Listen', 'Touch', 'Mouse')] [string]$Mode,
    [Parameter(Mandatory)] [string]$Evidence,
    [int]$X,
    [int]$Y
)

$ErrorActionPreference = 'Stop'

if ($Mode -eq 'Listen') {
    Add-Type -AssemblyName System.Windows.Forms
    $form = [Windows.Forms.Form]::new()
    $form.StartPosition = [Windows.Forms.FormStartPosition]::Manual
    $form.Location = [Drawing.Point]::new(30, 420)
    $form.Size = [Drawing.Size]::new(220, 115)
    $form.TopMost = $true
    $button = [Windows.Forms.Button]::new()
    $button.Dock = [Windows.Forms.DockStyle]::Fill
    $button.Text = 'Background input receiver'
    $form.Controls.Add($button)
    $form.Add_Shown({
        $point = $button.PointToScreen([Drawing.Point]::new(85, 30))
        [IO.File]::WriteAllText((Join-Path $Evidence 'outside-point.json'), (@{ x = $point.X; y = $point.Y } | ConvertTo-Json -Compress))
    })
    $button.Add_Click({ [IO.File]::AppendAllText((Join-Path $Evidence 'outside-clicks.txt'), "click`n") })
    [Windows.Forms.Application]::Run($form)
    return
}

Add-Type @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading;

public static class OutsideInput {
    [StructLayout(LayoutKind.Sequential)]
    struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct PointerInfo {
        public uint Type, Id, Frame, Flags;
        public IntPtr Source, Target;
        public Point Position, Metric, RawPosition, RawMetric;
        public uint Time, History;
        public int Input;
        public uint Keys;
        public ulong Performance;
        public uint Change;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct TouchInfo {
        public PointerInfo Pointer;
        public uint Flags, Mask;
        public Rect Contact, RawContact;
        public uint Orientation, Pressure;
    }
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool InitializeTouchInjection(uint maxCount, uint feedback);
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool InjectTouchInput(uint count, ref TouchInfo contact);
    [DllImport("user32.dll")]
    static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")]
    static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);

    public static void Tap(int x, int y) {
        if (!InitializeTouchInjection(1, 3)) throw new Win32Exception();
        var touch = new TouchInfo {
            Pointer = new PointerInfo { Type = 2, Id = 1, Position = new Point { X = x, Y = y }, Flags = 0x10006 }
        };
        if (!InjectTouchInput(1, ref touch)) throw new Win32Exception();
        Thread.Sleep(70);
        touch.Pointer.Flags = 0x40000;
        if (!InjectTouchInput(1, ref touch)) throw new Win32Exception();
    }
    public static void Click(int x, int y) {
        SetCursorPos(x, y);
        mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
        mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    }
}
'@

if ($Mode -eq 'Touch') { [OutsideInput]::Tap($X, $Y) }
else { [OutsideInput]::Click($X, $Y) }
