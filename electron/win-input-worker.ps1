$ErrorActionPreference = 'Stop'
[Console]::InputEncoding  = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Windows.Forms
try { Add-Type -AssemblyName System.Speech } catch {}

$win32Code = @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class AirDiveNative {
    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int nIndex);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT {
        public uint type;
        public INPUTUNION u;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct INPUTUNION {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    private const uint INPUT_MOUSE = 0;
    private const uint INPUT_KEYBOARD = 1;

    private const uint MOUSEEVENTF_LEFTDOWN   = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP     = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN  = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP    = 0x0010;
    private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    private const uint MOUSEEVENTF_MIDDLEUP   = 0x0040;
    private const uint MOUSEEVENTF_WHEEL      = 0x0800;
    private const uint MOUSEEVENTF_HWHEEL     = 0x01000;

    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    private const uint KEYEVENTF_KEYUP       = 0x0002;
    private const uint KEYEVENTF_UNICODE     = 0x0004;

    public static void InitDpi() {
        try {
            // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch {}
        }
    }

    public static int ScreenWidth() {
        return GetSystemMetrics(0);
    }

    public static int ScreenHeight() {
        return GetSystemMetrics(1);
    }

    public static string ForegroundTitle() {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return "";
        StringBuilder sb = new StringBuilder(512);
        GetWindowText(hwnd, sb, sb.Capacity);
        return sb.ToString();
    }

    // Moves cursor smoothly and returns false if the human physically moved the mouse away.
    public static bool MoveSmooth(int targetX, int targetY, int durationMs, bool detectTakeover) {
        POINT start;
        GetCursorPos(out start);
        int steps = Math.Max(1, Math.Min(45, durationMs / 12));
        if (durationMs <= 16) {
            SetCursorPos(targetX, targetY);
            return true;
        }
        int expectedX = start.X;
        int expectedY = start.Y;
        for (int i = 1; i <= steps; i++) {
            if (detectTakeover && i > 1) {
                POINT current;
                GetCursorPos(out current);
                double drift = Math.Sqrt(Math.Pow(current.X - expectedX, 2) + Math.Pow(current.Y - expectedY, 2));
                if (drift > 36) {
                    return false;
                }
            }
            double t = (double)i / steps;
            // Smooth cubic ease-out
            double eased = 1.0 - Math.Pow(1.0 - t, 3.0);
            int nx = (int)Math.Round(start.X + (targetX - start.X) * eased);
            int ny = (int)Math.Round(start.Y + (targetY - start.Y) * eased);
            SetCursorPos(nx, ny);
            expectedX = nx;
            expectedY = ny;
            Thread.Sleep(Math.Max(6, durationMs / steps));
        }
        SetCursorPos(targetX, targetY);
        return true;
    }

    private static void SendMouseFlag(uint flag, uint mouseData = 0) {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].u.mi.dwFlags = flag;
        inputs[0].u.mi.mouseData = mouseData;
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static bool ClickAt(int x, int y, string button, int clicks, int durationMs, bool detectTakeover) {
        if (!MoveSmooth(x, y, durationMs, detectTakeover)) return false;
        Thread.Sleep(25);
        uint downFlag = MOUSEEVENTF_LEFTDOWN;
        uint upFlag = MOUSEEVENTF_LEFTUP;
        if (button == "right") {
            downFlag = MOUSEEVENTF_RIGHTDOWN;
            upFlag = MOUSEEVENTF_RIGHTUP;
        } else if (button == "middle") {
            downFlag = MOUSEEVENTF_MIDDLEDOWN;
            upFlag = MOUSEEVENTF_MIDDLEUP;
        }
        int count = Math.Max(1, Math.Min(3, clicks));
        for (int i = 0; i < count; i++) {
            SendMouseFlag(downFlag);
            Thread.Sleep(22);
            SendMouseFlag(upFlag);
            if (i < count - 1) Thread.Sleep(75);
        }
        return true;
    }

    public static bool Drag(int fromX, int fromY, int toX, int toY, int durationMs, bool detectTakeover) {
        if (!MoveSmooth(fromX, fromY, Math.Max(100, durationMs / 2), detectTakeover)) return false;
        Thread.Sleep(30);
        SendMouseFlag(MOUSEEVENTF_LEFTDOWN);
        Thread.Sleep(30);
        bool ok = MoveSmooth(toX, toY, Math.Max(160, durationMs), detectTakeover);
        Thread.Sleep(30);
        SendMouseFlag(MOUSEEVENTF_LEFTUP);
        return ok;
    }

    public static bool ScrollAt(int x, int y, int deltaY, int deltaX, int durationMs, bool detectTakeover) {
        if (!MoveSmooth(x, y, durationMs, detectTakeover)) return false;
        Thread.Sleep(20);
        if (deltaY != 0) {
            SendMouseFlag(MOUSEEVENTF_WHEEL, unchecked((uint)(deltaY * 120)));
        }
        if (deltaX != 0) {
            SendMouseFlag(MOUSEEVENTF_HWHEEL, unchecked((uint)(deltaX * 120)));
        }
        return true;
    }

    private static void SendVk(ushort vk, bool keyUp) {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].u.ki.wVk = vk;
        uint flags = keyUp ? KEYEVENTF_KEYUP : 0;
        // Extended keys (arrows, ins, del, home, end, pgup, pgdn, win)
        if ((vk >= 0x21 && vk <= 0x2E) || vk == 0x5B || vk == 0x5C) {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        inputs[0].u.ki.dwFlags = flags;
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void TypeUnicode(string text, int delayMs) {
        if (string.IsNullOrEmpty(text)) return;
        foreach (char ch in text) {
            if (ch == '\r') continue;
            if (ch == '\n') {
                SendVk(0x0D, false);
                Thread.Sleep(12);
                SendVk(0x0D, true);
            } else if (ch == '\t') {
                SendVk(0x09, false);
                Thread.Sleep(12);
                SendVk(0x09, true);
            } else {
                INPUT[] inputs = new INPUT[2];
                inputs[0].type = INPUT_KEYBOARD;
                inputs[0].u.ki.wScan = ch;
                inputs[0].u.ki.dwFlags = KEYEVENTF_UNICODE;
                inputs[1].type = INPUT_KEYBOARD;
                inputs[1].u.ki.wScan = ch;
                inputs[1].u.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
                SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
            }
            if (delayMs > 0) Thread.Sleep(delayMs);
        }
    }

    private static ushort MapKey(string name) {
        string k = (name ?? "").Trim().ToLowerInvariant();
        switch (k) {
            case "ctrl": case "control": return 0x11;
            case "shift": return 0x10;
            case "alt": case "option": return 0x12;
            case "win": case "meta": case "cmd": case "super": case "windows": return 0x5B;
            case "enter": case "return": return 0x0D;
            case "tab": return 0x09;
            case "esc": case "escape": return 0x1B;
            case "space": case "spacebar": return 0x20;
            case "backspace": case "back": return 0x08;
            case "delete": case "del": return 0x2E;
            case "insert": case "ins": return 0x2D;
            case "home": return 0x24;
            case "end": return 0x23;
            case "pageup": case "pgup": return 0x21;
            case "pagedown": case "pgdn": return 0x22;
            case "left": case "arrowleft": return 0x25;
            case "up": case "arrowup": return 0x26;
            case "right": case "arrowright": return 0x27;
            case "down": case "arrowdown": return 0x28;
            case "capslock": return 0x14;
            case "printscreen": case "prtsc": return 0x2C;
            case "volumeup": return 0xAF;
            case "volumedown": return 0xAE;
            case "volumemute": return 0xAD;
            case "playpause": return 0xB3;
            case "f1": return 0x70; case "f2": return 0x71; case "f3": return 0x72;
            case "f4": return 0x73; case "f5": return 0x74; case "f6": return 0x75;
            case "f7": return 0x76; case "f8": return 0x77; case "f9": return 0x78;
            case "f10": return 0x79; case "f11": return 0x7A; case "f12": return 0x7B;
            case "plus": case "=": case "equal": return 0xBB;
            case "minus": case "-": return 0xBD;
            case ",": case "comma": return 0xBC;
            case ".": case "period": return 0xBE;
            case "/": case "slash": return 0xBF;
            case ";": case "semicolon": return 0xBA;
            case "[": return 0xDB; case "]": return 0xDD; case "\\": return 0xDC;
        }
        if (k.Length == 1) {
            char c = char.ToUpperInvariant(k[0]);
            if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
                return (ushort)c;
            }
        }
        return 0;
    }

    public static bool PressHotkey(string[] keys) {
        List<ushort> vks = new List<ushort>();
        foreach (string k in keys) {
            ushort vk = MapKey(k);
            if (vk != 0) vks.Add(vk);
        }
        if (vks.Count == 0) return false;
        for (int i = 0; i < vks.Count; i++) {
            SendVk(vks[i], false);
            Thread.Sleep(18);
        }
        Thread.Sleep(35);
        for (int i = vks.Count - 1; i >= 0; i--) {
            SendVk(vks[i], true);
            Thread.Sleep(14);
        }
        return true;
    }
}
"@

Add-Type -TypeDefinition $win32Code -Language CSharp
[AirDiveNative]::InitDpi()

function Resolve-WinTarget {
    param([string]$Target)
    $raw = ($Target + "").Trim()
    $low = $raw.ToLowerInvariant()
    switch ($low) {
        "chrome" { return "chrome" }
        "google chrome" { return "chrome" }
        "edge" { return "msedge" }
        "microsoft edge" { return "msedge" }
        "firefox" { return "firefox" }
        "notepad" { return "notepad.exe" }
        "calculator" { return "calc.exe" }
        "calc" { return "calc.exe" }
        "paint" { return "mspaint.exe" }
        "explorer" { return "explorer.exe" }
        "file explorer" { return "explorer.exe" }
        "files" { return "explorer.exe" }
        "cmd" { return "cmd.exe" }
        "command prompt" { return "cmd.exe" }
        "powershell" { return "powershell.exe" }
        "terminal" { return "wt.exe" }
        "windows terminal" { return "wt.exe" }
        "settings" { return "ms-settings:" }
        "windows settings" { return "ms-settings:" }
        "task manager" { return "taskmgr.exe" }
        "taskmgr" { return "taskmgr.exe" }
        "vscode" { return "code" }
        "vs code" { return "code" }
        "visual studio code" { return "code" }
        "word" { return "winword" }
        "microsoft word" { return "winword" }
        "excel" { return "excel" }
        "microsoft excel" { return "excel" }
        "powerpoint" { return "powerpnt" }
        "outlook" { return "outlook" }
        "spotify" { return "spotify:" }
        "discord" { return "discord:" }
        "slack" { return "slack:" }
        "downloads" { return (Join-Path $env:USERPROFILE "Downloads") }
        "desktop" { return (Join-Path $env:USERPROFILE "Desktop") }
        "documents" { return (Join-Path $env:USERPROFILE "Documents") }
        "pictures" { return (Join-Path $env:USERPROFILE "Pictures") }
        default { return $raw }
    }
}

$readyObj = @{
    ready = $true
    width = [AirDiveNative]::ScreenWidth()
    height = [AirDiveNative]::ScreenHeight()
}
[Console]::Out.WriteLine(($readyObj | ConvertTo-Json -Compress))
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }

    $id = ""
    try {
        $cmd = $line | ConvertFrom-Json
        $id = $cmd.id
        $action = $cmd.action
        $sw = [AirDiveNative]::ScreenWidth()
        $sh = [AirDiveNative]::ScreenHeight()

        switch ($action) {
            "info" {
                $resp = @{
                    id = $id; ok = $true
                    width = $sw; height = $sh
                    foregroundTitle = [AirDiveNative]::ForegroundTitle()
                }
            }
            "move" {
                $px = [int][Math]::Round(([double]$cmd.x / 1000.0) * $sw)
                $py = [int][Math]::Round(([double]$cmd.y / 1000.0) * $sh)
                $dur = if ($cmd.durationMs) { [int]$cmd.durationMs } else { 280 }
                $det = if ($null -ne $cmd.detectTakeover) { [bool]$cmd.detectTakeover } else { $true }
                $ok = [AirDiveNative]::MoveSmooth($px, $py, $dur, $det)
                $resp = @{ id = $id; ok = $ok; interrupted = (-not $ok) }
            }
            "click" {
                $px = [int][Math]::Round(([double]$cmd.x / 1000.0) * $sw)
                $py = [int][Math]::Round(([double]$cmd.y / 1000.0) * $sh)
                $btn = if ($cmd.button) { [string]$cmd.button } else { "left" }
                $clicks = if ($cmd.clicks) { [int]$cmd.clicks } else { 1 }
                $dur = if ($cmd.durationMs) { [int]$cmd.durationMs } else { 280 }
                $det = if ($null -ne $cmd.detectTakeover) { [bool]$cmd.detectTakeover } else { $true }
                $ok = [AirDiveNative]::ClickAt($px, $py, $btn, $clicks, $dur, $det)
                $resp = @{ id = $id; ok = $ok; interrupted = (-not $ok); px = $px; py = $py }
            }
            "drag" {
                $fx = [int][Math]::Round(([double]$cmd.x / 1000.0) * $sw)
                $fy = [int][Math]::Round(([double]$cmd.y / 1000.0) * $sh)
                $tx = [int][Math]::Round(([double]$cmd.toX / 1000.0) * $sw)
                $ty = [int][Math]::Round(([double]$cmd.toY / 1000.0) * $sh)
                $dur = if ($cmd.durationMs) { [int]$cmd.durationMs } else { 380 }
                $det = if ($null -ne $cmd.detectTakeover) { [bool]$cmd.detectTakeover } else { $true }
                $ok = [AirDiveNative]::Drag($fx, $fy, $tx, $ty, $dur, $det)
                $resp = @{ id = $id; ok = $ok; interrupted = (-not $ok) }
            }
            "scroll" {
                $px = [int][Math]::Round(([double]$cmd.x / 1000.0) * $sw)
                $py = [int][Math]::Round(([double]$cmd.y / 1000.0) * $sh)
                $dy = if ($cmd.deltaY) { [int]$cmd.deltaY } else { -3 }
                $dx = if ($cmd.deltaX) { [int]$cmd.deltaX } else { 0 }
                $dur = if ($cmd.durationMs) { [int]$cmd.durationMs } else { 200 }
                $det = if ($null -ne $cmd.detectTakeover) { [bool]$cmd.detectTakeover } else { $true }
                $ok = [AirDiveNative]::ScrollAt($px, $py, $dy, $dx, $dur, $det)
                $resp = @{ id = $id; ok = $ok; interrupted = (-not $ok) }
            }
            "type" {
                $txt = [string]$cmd.text
                $delay = if ($null -ne $cmd.charDelayMs) { [int]$cmd.charDelayMs } else { 12 }
                [AirDiveNative]::TypeUnicode($txt, $delay)
                $resp = @{ id = $id; ok = $true }
            }
            "hotkey" {
                $keys = @($cmd.keys | ForEach-Object { [string]$_ })
                $ok = [AirDiveNative]::PressHotkey($keys)
                $resp = @{ id = $id; ok = $ok }
            }
            "open_app" {
                $resolved = Resolve-WinTarget -Target ([string]$cmd.target)
                try {
                    Start-Process -FilePath $resolved | Out-Null
                    $resp = @{ id = $id; ok = $true; launched = $resolved }
                } catch {
                    # Fallback: try opening via Windows Explorer shell or Start Menu search
                    try {
                        Start-Process "explorer.exe" -ArgumentList $resolved | Out-Null
                        $resp = @{ id = $id; ok = $true; launched = $resolved }
                    } catch {
                        $resp = @{ id = $id; ok = $false; error = $_.Exception.Message }
                    }
                }
            }
            "transcribe_wav" {
                $wavPath = [string]$cmd.path
                if (-not (Test-Path -LiteralPath $wavPath)) {
                    $resp = @{ id = $id; ok = $false; error = "Audio file not found." }
                } else {
                    $engine = $null
                    try {
                        $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
                        if ($null -eq $installed -or $installed.Count -eq 0) {
                            throw "No Windows desktop speech language pack is installed on this PC."
                        }
                        $chosen = $installed | Where-Object { $_.Culture.Name -like "en-*" } | Select-Object -First 1
                        if ($null -eq $chosen) { $chosen = $installed[0] }
                        $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($chosen.Culture)
                        $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
                        $engine.SetInputToWaveFile($wavPath)
                        $sb = New-Object System.Text.StringBuilder
                        while ($true) {
                            $res = $engine.Recognize()
                            if ($null -eq $res) { break }
                            if ($res.Text) {
                                [void]$sb.Append($res.Text).Append(" ")
                            }
                        }
                        $resp = @{ id = $id; ok = $true; text = $sb.ToString().Trim(); culture = $chosen.Culture.Name }
                    } finally {
                        if ($null -ne $engine) { $engine.Dispose() }
                    }
                }
            }
            "quit" {
                break
            }
            default {
                $resp = @{ id = $id; ok = $false; error = "Unknown action: $action" }
            }
        }
    } catch {
        $resp = @{ id = $id; ok = $false; error = $_.Exception.Message }
    }

    [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
}
