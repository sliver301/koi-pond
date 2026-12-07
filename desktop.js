// desktop.js - Win32 helpers for the main process, done through small PowerShell
// scripts (Add-Type -> user32). No native Node modules.
'use strict';
const { execFile } = require('child_process');

function runPS(script, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 1 << 20 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error((stderr || err.message || '').trim()));
        resolve(String(stdout).trim());
      }
    );
  });
}

const USER32 = `
$ErrorActionPreference = 'Stop'
if (-not ('KoiDesk' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KoiDesk {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr SetParent(IntPtr c, IntPtr p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  // the real parent (GetParent returns the owner for popup-style windows)
  public static IntPtr GetParent(IntPtr h) { return GetAncestor(h, 1); }
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  // Classic layout: the WorkerW that sits right after the window holding SHELLDLL_DefView.
  public static IntPtr FindClassicWorker() {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate (IntPtr top, IntPtr l) {
      IntPtr dv = FindWindowEx(top, IntPtr.Zero, "SHELLDLL_DefView", null);
      if (dv != IntPtr.Zero) { found = FindWindowEx(IntPtr.Zero, top, "WorkerW", null); }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
}
[void][KoiDesk]::SetThreadDpiAwarenessContext([IntPtr](-4))
`;

// Attach the window behind the desktop icons and stretch it over the whole virtual screen.
// Returns { ok, mode: 'workerw'|'progman', ... } or { ok:false, reason }.
async function attachToDesktop(hwnd) {
  const script = USER32 + `
$h = [IntPtr][Int64]'${hwnd}'
$progman = [KoiDesk]::FindWindow('Progman', [NullString]::Value)
if ($progman -eq [IntPtr]::Zero) { 'FAIL no-progman'; exit }
$r = [IntPtr]::Zero
[void][KoiDesk]::SendMessageTimeout($progman, 0x052C, [IntPtr]0xD, [IntPtr]1, 0, 1000, [ref]$r)
[void][KoiDesk]::SendMessageTimeout($progman, 0x052C, [IntPtr]0, [IntPtr]0, 0, 1000, [ref]$r)
Start-Sleep -Milliseconds 200
$vx = [KoiDesk]::GetSystemMetrics(76); $vy = [KoiDesk]::GetSystemMetrics(77)
$vw = [KoiDesk]::GetSystemMetrics(78); $vh = [KoiDesk]::GetSystemMetrics(79)
$innerWorker = [KoiDesk]::FindWindowEx($progman, [IntPtr]::Zero, 'WorkerW', [NullString]::Value)
$mode = ''
if ($innerWorker -ne [IntPtr]::Zero) {
  # Windows 11 24H2+ layout: icons (SHELLDLL_DefView) and the wallpaper WorkerW are both children of Progman.
  $defView = [KoiDesk]::FindWindowEx($progman, [IntPtr]::Zero, 'SHELLDLL_DefView', [NullString]::Value)
  $parent = $progman; $mode = 'progman'
} else {
  $parent = [KoiDesk]::FindClassicWorker()
  if ($parent -eq [IntPtr]::Zero) { 'FAIL no-workerw'; exit }
  $mode = 'workerw'
}
if (-not [KoiDesk]::IsWindow($h)) { 'FAIL window-gone-before'; exit }
$old = [KoiDesk]::SetParent($h, $parent)
$err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
if ($old -eq [IntPtr]::Zero -and $err -ne 0) { "FAIL setparent-error-$err"; exit }
$pr = New-Object KoiDesk+RECT
[void][KoiDesk]::GetWindowRect($parent, [ref]$pr)
$x = $vx - $pr.L; $y = $vy - $pr.T
if ($mode -eq 'progman') {
  # our window just below the icons, the stock wallpaper below us
  [void][KoiDesk]::SetWindowPos($h, $defView, $x, $y, $vw, $vh, 0x0010 -bor 0x0040)
  [void][KoiDesk]::SetWindowPos($innerWorker, [IntPtr]1, 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010)
} else {
  [void][KoiDesk]::SetWindowPos($h, [IntPtr]::Zero, $x, $y, $vw, $vh, 0x0010 -bor 0x0040 -bor 0x0004)
}
$p = [KoiDesk]::GetParent($h)
if (-not [KoiDesk]::IsWindow($h)) { 'FAIL window-gone-after'; exit }
"OK $mode $([Int64]$parent) $([Int64]$p) $vx $vy $vw $vh"
`;
  const out = await runPS(script);
  const line = out.split(/\r?\n/).pop();
  const parts = line.split(' ');
  if (parts[0] !== 'OK') return { ok: false, reason: line };
  const [, mode, parent, actualParent, vx, vy, vw, vh] = parts;
  if (parent !== actualParent) return { ok: false, reason: 'SetParent did not stick' };
  return { ok: true, mode, parent, vx: +vx, vy: +vy, vw: +vw, vh: +vh };
}

// Is our window still a child of the desktop? (Explorer restarts destroy WorkerW.)
async function isAttached(hwnd, parent) {
  const out = await runPS(USER32 + `
$h = [IntPtr][Int64]'${hwnd}'
"$([Int64][KoiDesk]::GetParent($h)) $([KoiDesk]::IsWindow([IntPtr][Int64]'${parent}'))"`);
  const [p, alive] = out.trim().split(' ');
  return p === String(parent) && alive === 'True';
}

// Fallback mode: push a normal window to the bottom of the z-order.
function sendToBottom(hwnd) {
  return runPS(USER32 + `
$h = [IntPtr][Int64]'${hwnd}'
[void][KoiDesk]::SetWindowPos($h, [IntPtr]1, 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010)
'OK'`).catch(() => 'FAIL');
}

// Windows Location Services. Resolves { lat, lon, accuracy } or null (off / denied / timeout).
async function detectLocation() {
  const out = await runPS(`
Add-Type -AssemblyName System.Device
$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::Default)
[void]$w.TryStart($true, [TimeSpan]::FromSeconds(10))
$deadline = (Get-Date).AddSeconds(12)
while ((Get-Date) -lt $deadline) {
  $c = $w.Position.Location
  if (-not $c.IsUnknown) { break }
  if ($w.Permission -eq 'Denied') { break }
  Start-Sleep -Milliseconds 250
}
$c = $w.Position.Location
$w.Stop()
if ($c.IsUnknown) { "NONE $($w.Permission) $($w.Status)" } else {
  "OK $($c.Latitude.ToString([Globalization.CultureInfo]::InvariantCulture)) $($c.Longitude.ToString([Globalization.CultureInfo]::InvariantCulture)) $($c.HorizontalAccuracy.ToString([Globalization.CultureInfo]::InvariantCulture))"
}`, 25000);
  const line = out.split(/\r?\n/).pop().trim();
  const p = line.split(' ');
  if (p[0] !== 'OK') return { ok: false, reason: line };
  const lat = parseFloat(p[1]), lon = parseFloat(p[2]);
  if (!isFinite(lat) || !isFinite(lon)) return { ok: false, reason: line };
  return { ok: true, lat, lon, accuracy: parseFloat(p[3]) };
}

// Click ripples: a small PowerShell loop that watches the left mouse button (25 ms) and reports
// clicks that land on the desktop itself (the window under the cursor belongs to Progman/WorkerW,
// or is our own pond window). Clicks on other apps are ignored. Prints "C x y" in physical pixels.
// Returns { stop() }.
const { spawn } = require('child_process');
function watchClicks(pondHwnd, onClick, onExit) {
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class KoiClick {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  public static string Probe(long pond) {
    POINT p; GetCursorPos(out p);
    IntPtr root = GetAncestor(WindowFromPoint(p), 2);
    var sb = new StringBuilder(64); GetClassName(root, sb, 64);
    string c = sb.ToString();
    if (c == "Progman" || c == "WorkerW" || root.ToInt64() == pond) return "C " + p.X + " " + p.Y;
    return null;
  }
}
'@
[void][KoiClick]::SetThreadDpiAwarenessContext([IntPtr](-4))
$was = $false
while ($true) {
  $down = ([KoiClick]::GetAsyncKeyState(1) -band 0x8000) -ne 0
  if ($down -and -not $was) { $r = [KoiClick]::Probe(${pondHwnd}); if ($r) { [Console]::Out.WriteLine($r); [Console]::Out.Flush() } }
  $was = $down
  Start-Sleep -Milliseconds 25
}`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const ps = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
  let buf = '';
  ps.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      const m = /^C (-?\d+) (-?\d+)$/.exec(line);
      if (m) onClick(+m[1], +m[2]);
    }
  });
  ps.on('exit', (code) => onExit && onExit(code));
  return { stop() { try { ps.kill(); } catch (_) {} } };
}

module.exports = { runPS, attachToDesktop, isAttached, sendToBottom, detectLocation, watchClicks };
