param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') { throw 'Isolated GitHub Windows runner required' }
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class IslandProbe {
    [DllImport("kernel32", SetLastError=true)] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
    [DllImport("advapi32", SetLastError=true)] static extern bool OpenProcessToken(IntPtr process, int access, out IntPtr token);
    [DllImport("advapi32", SetLastError=true)] static extern bool GetTokenInformation(IntPtr token, int type, out int data, int len, out int required);
    [DllImport("user32.dll")] public static extern IntPtr GetShellWindow();
    public static string Elevation(int pid) {
        IntPtr handle = OpenProcess(0x1000, false, pid); // query-only
        if (handle == IntPtr.Zero) return "unavailable:" + Marshal.GetLastWin32Error();
        try {
            IntPtr token;
            if (!OpenProcessToken(handle, 0x8, out token)) return "unavailable:" + Marshal.GetLastWin32Error();
            try {
                int info, returned;
                if (!GetTokenInformation(token, 20, out info, 4, out returned)) return "unavailable:" + Marshal.GetLastWin32Error();
                return info == 0 ? "not elevated" : "elevated";
            } finally { CloseHandle(token); }
        } finally { CloseHandle(handle); }
    }
}
'@
$filter = "Name = 'dynamic-island.exe' or Name Like '%-$Version-installer.exe' or Name = 'Dynamic.Island_${Version}_x64-setup.exe'"
$trace = $filter.Replace('Name ', 'ProcessName ')
$source = 'IslandScopedProcessStart'
try {
    Register-CimIndicationEvent -Namespace root/cimv2 -Query "SELECT * FROM Win32_ProcessStartTrace WHERE $trace" -SourceIdentifier $source | Out-Null
    Write-Output 'Scoped process-start trace registered'
} catch { Write-Output ('Process-start trace unavailable: ' + $_.Exception.HResult) }
Write-Output ("ISLAND_WATCH_READY probeElevation={0} session={1} shellHwnd={2}" -f [IslandProbe]::Elevation($PID),(Get-Process -Id $PID).SessionId,[IslandProbe]::GetShellWindow())
$seen = @{}
$ended = @{}
$traceSeen = @{}
$deadline = [DateTime]::UtcNow.AddSeconds(230)
while ([DateTime]::UtcNow -lt $deadline) {
    foreach ($ev in @(Get-Event -SourceIdentifier $source -ErrorAction SilentlyContinue)) {
        $p = $ev.SourceEventArgs.NewEvent
        if ($p -and !$traceSeen.ContainsKey($p.ProcessID)) {
            $traceSeen[$p.ProcessID] = $true
            Write-Output ("Trace {0} PID={1} parentPID={2} session={3}" -f $p.ProcessName,$p.ProcessID,$p.ParentProcessID,$p.SessionID)
        }
        Remove-Event -EventIdentifier $ev.EventIdentifier
    }
    foreach ($p in @(Get-CimInstance Win32_Process -Filter $filter -ErrorAction SilentlyContinue)) {
        $id = $p.ProcessId
        if ($seen.ContainsKey($id)) { continue }
        $name = $p.Name
        if ($name -ieq 'dynamic-island.exe' -and $p.ExecutablePath -and $p.ExecutablePath -ine $env:ISLAND_QA_EXE) { continue }
        $owner = Invoke-CimMethod -InputObject $p -MethodName GetOwnerSid -ErrorAction SilentlyContinue
        $diagnostics = [ordered]@{
            name = $name; pid = $id; parentPid = $p.ParentProcessId; session = $p.SessionId
            sameOwner = ($owner.ReturnValue -eq 0 -and $owner.Sid -eq $env:ISLAND_QA_EXPECT_SID)
            approvedHostPath = ($p.ExecutablePath -ieq $env:ISLAND_QA_EXE)
            elevation = [IslandProbe]::Elevation($id)
            cmdAvailable = [bool]$p.CommandLine
            quiet = ($p.CommandLine -match '(?i)\s/S(?:\s|$)')
            update = ($p.CommandLine -match '(?i)\s/UPDATE(?:\s|$)')
            restart = ($p.CommandLine -match '(?i)\s/R(?:\s|$)')
            args = ($p.CommandLine -match '(?i)\s/ARGS(?:\s|$)')
        }
        Write-Output ('Scoped process ' + ($diagnostics | ConvertTo-Json -Compress))
        $seen[$id] = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($seen[$id]) { try { $null = $seen[$id].Handle } catch {} }
    }
    foreach ($id in $seen.Keys) {
        $p = $seen[$id]
        if (!$p -or $ended.ContainsKey($id)) { continue }
        try {
            if ($p.HasExited) { $ended[$id] = $true; Write-Output ("Scoped PID {0} exit={1}" -f $id,$p.ExitCode) }
        } catch {}
    }
    Start-Sleep -Milliseconds 90
}
Unregister-Event -SourceIdentifier $source -ErrorAction SilentlyContinue
