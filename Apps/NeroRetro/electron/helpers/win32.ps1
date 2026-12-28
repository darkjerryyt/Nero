param([Parameter(Mandatory = $true)][string]$Payload)
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $req = $Payload | ConvertFrom-Json
  if (-not ('NeroRetroWin32' -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class NeroRetroWin32 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int index);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] public static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int index, IntPtr value);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetWindowDC(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr hWnd, IntPtr hdc);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool AdjustWindowRectEx(ref RECT rect, uint style, bool menu, uint exStyle);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  public static string Title(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, sb.Capacity); return sb.ToString(); }
  public static List<IntPtr> WindowsForProcesses(HashSet<uint> pids) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pids.Contains(pid)) { string t = Title(h); if (!string.IsNullOrEmpty(t)) list.Add(h); }
      return true;
    }, IntPtr.Zero);
    return list;
  }
  public static RECT MonitorRect(IntPtr h) {
    IntPtr m = MonitorFromWindow(h, 2);
    MONITORINFO mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (m != IntPtr.Zero && GetMonitorInfo(m, ref mi)) return mi.rcMonitor;
    RECT r = new RECT(); r.Left = 0; r.Top = 0; r.Right = 1920; r.Bottom = 1080; return r;
  }
  public static RECT ClientOuter(IntPtr h, int cw, int ch) {
    long style = GetWindowLongPtr(h, -16).ToInt64();
    long ex = GetWindowLongPtr(h, -20).ToInt64();
    RECT r = new RECT(); r.Left = 0; r.Top = 0; r.Right = cw; r.Bottom = ch;
    AdjustWindowRectEx(ref r, (uint)style, false, (uint)ex);
    return r;
  }
}
"@
  }
  $out = @{ ok = $false; action = [string]$req.action }
  $hwnd = [IntPtr]::Zero
  if ($req.hwnd) { $hwnd = [IntPtr][long]$req.hwnd }

  function Get-Descendants([int]$rootPid) {
    $set = New-Object 'System.Collections.Generic.HashSet[uint32]'
    [void]$set.Add([uint32]$rootPid)
    try {
      $procs = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId -ErrorAction SilentlyContinue
      $changed = $true
      while ($changed) {
        $changed = $false
        foreach ($p in $procs) {
          if ($set.Contains([uint32]$p.ParentProcessId) -and -not $set.Contains([uint32]$p.ProcessId)) {
            [void]$set.Add([uint32]$p.ProcessId); $changed = $true
          }
        }
      }
    } catch { }
    return $set
  }

  if ($req.action -eq 'find') {
    $pidNum = [int]$req.pid
    $set = Get-Descendants $pidNum
    $wins = [NeroRetroWin32]::WindowsForProcesses($set)
    if ($wins.Count -gt 0) {
      $best = $wins[0]; $bestArea = 0
      foreach ($w in $wins) {
        $r = New-Object NeroRetroWin32+RECT
        if ([NeroRetroWin32]::GetWindowRect($w, [ref]$r)) {
          $area = ($r.Right - $r.Left) * ($r.Bottom - $r.Top)
          if ($area -gt $bestArea) { $bestArea = $area; $best = $w }
        }
      }
      $rr = New-Object NeroRetroWin32+RECT
      [void][NeroRetroWin32]::GetWindowRect($best, [ref]$rr)
      $style = [NeroRetroWin32]::GetWindowLongPtr($best, -16).ToInt64()
      $ex = [NeroRetroWin32]::GetWindowLongPtr($best, -20).ToInt64()
      $out = @{ ok = $true; found = $true; hwnd = $best.ToInt64().ToString(); title = [NeroRetroWin32]::Title($best); x = $rr.Left; y = $rr.Top; w = ($rr.Right - $rr.Left); h = ($rr.Bottom - $rr.Top); style = $style; exstyle = $ex; windowCount = $wins.Count; pid = $pidNum }
    } else {
      $out = @{ ok = $true; found = $false; pid = $pidNum }
    }
  }
  elseif ($req.action -eq 'focus') {
    if ($hwnd -ne [IntPtr]::Zero -and [NeroRetroWin32]::IsWindow($hwnd)) {
      if ([NeroRetroWin32]::IsIconic($hwnd)) { [void][NeroRetroWin32]::ShowWindow($hwnd, 9) }
      [void][NeroRetroWin32]::BringWindowToTop($hwnd)
      $ok = [NeroRetroWin32]::SetForegroundWindow($hwnd)
      $out = @{ ok = $true; focused = $ok }
    } else { $out = @{ ok = $false; error = 'Fenster nicht gefunden.' } }
  }
  elseif ($req.action -eq 'place') {
    if ($hwnd -ne [IntPtr]::Zero -and [NeroRetroWin32]::IsWindow($hwnd)) {
      $cw = [int]$req.clientW; $ch = [int]$req.clientH
      $r = New-Object NeroRetroWin32+RECT
      if ($cw -gt 0 -and $ch -gt 0) {
        $r = [NeroRetroWin32]::ClientOuter($hwnd, $cw, $ch)
        $w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
      } else { $w = [int]$req.w; $h = [int]$req.h }
      $x = [int]$req.x; $y = [int]$req.y
      $ok = [NeroRetroWin32]::SetWindowPos($hwnd, [IntPtr]::Zero, $x, $y, $w, $h, 0x0014)
      $out = @{ ok = $ok; x = $x; y = $y; w = $w; h = $h }
    } else { $out = @{ ok = $false; error = 'Fenster nicht gefunden.' } }
  }
  elseif ($req.action -eq 'borderless') {
    if ($hwnd -ne [IntPtr]::Zero -and [NeroRetroWin32]::IsWindow($hwnd)) {
      $mr = [NeroRetroWin32]::MonitorRect($hwnd)
      $oldStyle = [NeroRetroWin32]::GetWindowLongPtr($hwnd, -16).ToInt64()
      $oldEx = [NeroRetroWin32]::GetWindowLongPtr($hwnd, -20).ToInt64()
      $rect = New-Object NeroRetroWin32+RECT
      [void][NeroRetroWin32]::GetWindowRect($hwnd, [ref]$rect)
      # WS_POPUP | WS_VISIBLE, WS_EX_APPWINDOW entfernen
      $newStyle = 0x90000000
      $newEx = $oldEx -band (-bnot 0x00040000)
      [void][NeroRetroWin32]::SetWindowLongPtr($hwnd, -16, [IntPtr]$newStyle)
      [void][NeroRetroWin32]::SetWindowLongPtr($hwnd, -20, [IntPtr]$newEx)
      $ok = [NeroRetroWin32]::SetWindowPos($hwnd, [IntPtr](-1), $mr.Left, $mr.Top, ($mr.Right - $mr.Left), ($mr.Bottom - $mr.Top), 0x0020 -bor 0x0040 -bor 0x0004)
      $out = @{ ok = $ok; hwnd = $hwnd.ToInt64().ToString(); oldStyle = $oldStyle; oldEx = $oldEx; oldX = $rect.Left; oldY = $rect.Top; oldW = ($rect.Right - $rect.Left); oldH = ($rect.Bottom - $rect.Top); x = $mr.Left; y = $mr.Top; w = ($mr.Right - $mr.Left); h = ($mr.Bottom - $mr.Top) }
    } else { $out = @{ ok = $false; error = 'Fenster nicht gefunden.' } }
  }
  elseif ($req.action -eq 'restore') {
    if ($hwnd -ne [IntPtr]::Zero -and [NeroRetroWin32]::IsWindow($hwnd)) {
      [void][NeroRetroWin32]::SetWindowLongPtr($hwnd, -16, [IntPtr][long]$req.style)
      [void][NeroRetroWin32]::SetWindowLongPtr($hwnd, -20, [IntPtr][long]$req.exstyle)
      $ok = [NeroRetroWin32]::SetWindowPos($hwnd, [IntPtr]::Zero, [int]$req.x, [int]$req.y, [int]$req.w, [int]$req.h, 0x0020 -bor 0x0004 -bor 0x0010)
      $out = @{ ok = $ok; x = [int]$req.x; y = [int]$req.y; w = [int]$req.w; h = [int]$req.h }
    } else { $out = @{ ok = $false; error = 'Fenster nicht gefunden.' } }
  }
  elseif ($req.action -eq 'close') {
    if ($hwnd -ne [IntPtr]::Zero -and [NeroRetroWin32]::IsWindow($hwnd)) {
      $ok = [NeroRetroWin32]::PostMessage($hwnd, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
      $out = @{ ok = $ok }
    } else { $out = @{ ok = $false; error = 'Fenster nicht gefunden.' } }
  }
  elseif ($req.action -eq 'screenshot') {
    if ($hwnd -eq [IntPtr]::Zero -or -not [NeroRetroWin32]::IsWindow($hwnd)) { $out = @{ ok = $false; error = 'Fenster nicht gefunden.' } }
    else {
      Add-Type -AssemblyName System.Drawing
      $r = New-Object NeroRetroWin32+RECT
      [void][NeroRetroWin32]::GetWindowRect($hwnd, [ref]$r)
      $w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
      if ($w -le 0 -or $h -le 0) { $out = @{ ok = $false; error = 'Fenster hat keine Größe.' } }
      else {
        $bmp = New-Object System.Drawing.Bitmap($w, $h)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $hdc = $g.GetHdc()
        $printed = [NeroRetroWin32]::PrintWindow($hwnd, $hdc, 2)
        if (-not $printed) { $printed = [NeroRetroWin32]::PrintWindow($hwnd, $hdc, 0) }
        $g.ReleaseHdc($hdc)
        if (-not $printed) {
          $g.CopyFromScreen($r.Left, $r.Top, 0, 0, (New-Object System.Drawing.Size($w, $h)))
        }
        $g.Dispose()
        $bmp.Save([string]$req.out, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        $fi = Get-Item -LiteralPath ([string]$req.out)
        $out = @{ ok = $true; path = [string]$req.out; bytes = $fi.Length; width = $w; height = $h; method = $(if ($printed) { 'printwindow' } else { 'screen' }) }
      }
    }
  }
  elseif ($req.action -eq 'probe') {
    $out = @{ ok = $true; probe = $true }
  }
  else { $out = @{ ok = $false; error = 'Unbekannte Aktion.' } }
  $out | ConvertTo-Json -Compress -Depth 5
} catch {
  @{ ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}
