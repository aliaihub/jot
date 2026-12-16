// JotSelect: small Windows helper behind Jot's "select text, click Jot" button.
//
// What it does:
//  * Watches mouse buttons with a low-level mouse hook. It installs no keyboard hook and reads
//    no text on its own. It reports gestures that usually select text: a drag, a double or triple
//    click, or a Shift+click that starts on the text (I-beam) cursor.
//  * When Jot asks ("get"), it reads the selection in the foreground app: UI Automation first,
//    then a simulated Ctrl+C with the previous clipboard contents put back afterwards.
//
// Protocol: JSON lines on stdout. Commands on stdin: "get <id>" and "quit". It exits when stdin closes.
// Built by Jot with the .NET Framework compiler that ships with Windows (C# 5).
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using System.Windows.Forms;

static class JotSelect
{
    delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public uint mouseData, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT pt; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public POINT pt; }

    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint tid);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO ci);
    [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr inst, IntPtr id);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
    [DllImport("user32.dll")] static extern uint GetDoubleClickTime();
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);

    const int WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_RBUTTONDOWN = 0x204, WM_MBUTTONDOWN = 0x207, WM_MOUSEWHEEL = 0x20A;
    const int VK_SHIFT = 0x10, VK_CONTROL = 0x11, VK_MENU = 0x12, VK_LWIN = 0x5B, VK_RWIN = 0x5C;

    // Apps where Ctrl+C can mean "stop the running program": never send it there.
    static readonly HashSet<string> Terminals = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "WindowsTerminal", "OpenConsole", "conhost", "cmd", "powershell", "pwsh", "wsl", "bash",
        "mintty", "wezterm-gui", "alacritty", "kitty", "Hyper", "Tabby", "putty", "kitty_portable", "ubuntu"
    };

    class Ev { public int msg, x, y; public uint time; public bool ibeam, shift; public IntPtr cursor; }

    static readonly BlockingCollection<Ev> Events = new BlockingCollection<Ev>();
    static readonly object OutLock = new object();
    static HookProc hookRef; // keep the delegate alive
    static IntPtr ibeamCursor;
    static uint jotPid;
    static volatile int downSeq;
    static readonly bool Debug = Environment.GetEnvironmentVariable("JOT_SELECT_DEBUG") != null;

    [STAThread]
    static int Main(string[] args)
    {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { try { SetProcessDPIAware(); } catch { } }
        if (args.Length > 0) uint.TryParse(args[0], out jotPid);
        ibeamCursor = LoadCursor(IntPtr.Zero, new IntPtr(32513)); // IDC_IBEAM

        Thread hook = new Thread(HookThread); hook.IsBackground = true; hook.Start();
        Thread worker = new Thread(Worker); worker.IsBackground = true; worker.Start();

        Emit("{\"t\":\"ready\"}");
        string line;
        while ((line = Console.ReadLine()) != null)
        {
            line = line.Trim();
            if (line == "quit") break;
            if (line.StartsWith("get"))
            {
                if (Debug) Emit("{\"t\":\"debug\",\"get\":" + Q(line) + "}");
                string id = line.Length > 4 ? line.Substring(4).Trim() : "0";
                try { Emit(ReadSelection(id)); }
                catch (Exception e) { Emit("{\"t\":\"text\",\"id\":" + Q(id) + ",\"text\":\"\",\"error\":" + Q(e.Message) + "}"); }
            }
        }
        return 0;
    }

    // ---------- mouse watching ----------
    static void HookThread()
    {
        hookRef = OnMouse;
        IntPtr h = SetWindowsHookEx(14 /* WH_MOUSE_LL */, hookRef, GetModuleHandle(null), 0);
        if (h == IntPtr.Zero) { Emit("{\"t\":\"error\",\"error\":\"mouse hook failed\"}"); return; }
        MSG m;
        while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
    }

    static IntPtr OnMouse(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
        {
            int msg = w.ToInt32();
            if (msg == WM_LBUTTONDOWN || msg == WM_LBUTTONUP || msg == WM_RBUTTONDOWN || msg == WM_MBUTTONDOWN || msg == WM_MOUSEWHEEL)
            {
                MSLLHOOKSTRUCT s = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(l, typeof(MSLLHOOKSTRUCT));
                {
                    Ev e = new Ev { msg = msg, x = s.pt.x, y = s.pt.y, time = s.time };
                    if (msg == WM_LBUTTONDOWN)
                    {
                        CURSORINFO ci = new CURSORINFO(); ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
                        e.ibeam = GetCursorInfo(ref ci) && ci.hCursor == ibeamCursor;
                        e.cursor = ci.hCursor;
                        e.shift = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
                    }
                    Events.Add(e); // the hook must return fast; the worker does the rest
                }
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, w, l);
    }

    static void Worker()
    {
        uint dblTime = GetDoubleClickTime();
        int dblX = GetSystemMetrics(36), dblY = GetSystemMetrics(37); // SM_CXDOUBLECLK, SM_CYDOUBLECLK
        int clicks = 0, downX = 0, downY = 0;
        uint downTime = 0, lastWheel = 0;
        bool downIbeam = false, downShift = false;

        foreach (Ev e in Events.GetConsumingEnumerable())
        {
            if (e.msg == WM_LBUTTONDOWN)
            {
                bool again = clicks > 0 && e.time - downTime <= dblTime
                    && Math.Abs(e.x - downX) <= dblX && Math.Abs(e.y - downY) <= dblY;
                clicks = again ? clicks + 1 : 1;
                downSeq++;
                downX = e.x; downY = e.y; downTime = e.time;
                downIbeam = e.ibeam; downShift = e.shift;
                Emit("{\"t\":\"down\",\"x\":" + e.x + ",\"y\":" + e.y + "}");
                if (Debug)
                {
                    uint dp; string da, dt; Foreground(out dp, out da, out dt);
                    Emit("{\"t\":\"debug\",\"cursor\":\"" + e.cursor.ToString("x") + "\",\"ibeamHandle\":\"" + ibeamCursor.ToString("x") +
                         "\",\"ibeam\":" + (e.ibeam ? "true" : "false") + ",\"clicks\":" + clicks + ",\"app\":" + Q(da) + "}");
                }
            }
            else if (e.msg == WM_LBUTTONUP)
            {
                if (Debug) Emit("{\"t\":\"debug\",\"up\":true,\"dist2\":" + ((e.x - downX) * (e.x - downX) + (e.y - downY) * (e.y - downY)) + "}");
                int dx = e.x - downX, dy = e.y - downY;
                string kind = null;
                if (dx * dx + dy * dy >= 36) kind = "drag";
                else if (clicks >= 2) kind = "click" + clicks;
                else if (downShift && downIbeam) kind = "shift";
                if (kind == null) continue;
                uint pid; string app, title;
                Foreground(out pid, out app, out title);
                if (pid == jotPid) continue;
                string sel = "{\"t\":\"sel\",\"kind\":\"" + kind + "\",\"x\":" + e.x + ",\"y\":" + e.y + ",\"app\":" + Q(app) + "}";
                if (downIbeam) { Emit(sel); continue; }
                // Didn't start on the text cursor (blank margin, a link, a page with its own cursor...).
                // Ask the app, without touching the clipboard, whether text is now selected.
                int seq = downSeq;
                uint fgPid = pid;
                Task.Factory.StartNew(() =>
                {
                    Thread.Sleep(60); // let the app finish updating its selection
                    Task<string> probe = Task.Factory.StartNew(() => ReadUia(fgPid));
                    bool ok = probe.Wait(700) && !string.IsNullOrEmpty(probe.Result);
                    if (Debug) Emit("{\"t\":\"debug\",\"probe\":" + (ok ? "true" : "false") + "}");
                    if (ok && seq == downSeq) Emit(sel);
                });
            }
            else if (e.msg == WM_MOUSEWHEEL)
            {
                if (e.time - lastWheel < 250) continue;
                lastWheel = e.time;
                Emit("{\"t\":\"down\",\"x\":" + e.x + ",\"y\":" + e.y + ",\"wheel\":true}");
            }
            else Emit("{\"t\":\"down\",\"x\":" + e.x + ",\"y\":" + e.y + "}");
        }
    }

    static readonly Dictionary<uint, string> NameCache = new Dictionary<uint, string>();
    static void Foreground(out uint pid, out string app, out string title)
    {
        IntPtr fg = GetForegroundWindow();
        GetWindowThreadProcessId(fg, out pid);
        StringBuilder sb = new StringBuilder(512);
        GetWindowText(fg, sb, sb.Capacity);
        title = sb.ToString();
        lock (NameCache)
        {
            if (!NameCache.TryGetValue(pid, out app))
            {
                try { app = Process.GetProcessById((int)pid).ProcessName; } catch { app = ""; }
                NameCache[pid] = app;
            }
        }
    }

    // ---------- reading the selection ----------
    static string ReadSelection(string id)
    {
        uint pid; string app, title;
        Foreground(out pid, out app, out title);
        string via = "uia";
        string text = null;
        bool blocked = false;

        // 1) UI Automation: no keystrokes, clipboard untouched. Time-boxed in case the app hangs.
        if (Environment.GetEnvironmentVariable("JOT_SELECT_NOUIA") == null) // test switch for the fallback
        {
            Stopwatch dsw = Stopwatch.StartNew();
            Task<string> t = Task.Factory.StartNew(() => ReadUia(pid));
            bool done = t.Wait(900);
            if (done) text = t.Result;
            if (Debug) Emit("{\"t\":\"debug\",\"uiaDone\":" + (done ? "true" : "false") + ",\"ms\":" + dsw.ElapsedMilliseconds + ",\"len\":" + (text == null ? -1 : text.Length) + "}");
        }

        // 2) Ctrl+C with the clipboard put back afterwards. Never in terminals.
        if (string.IsNullOrEmpty(text))
        {
            if (pid == jotPid || Terminals.Contains(app ?? "")) blocked = true;
            else
            {
                via = "copy";
                if (Debug) Emit("{\"t\":\"debug\",\"copy\":\"start\"}");
                text = CopyFallback();
                if (Debug) Emit("{\"t\":\"debug\",\"copy\":\"end\",\"len\":" + (text == null ? -1 : text.Length) + "}");
            }
        }
        return "{\"t\":\"text\",\"id\":" + Q(id) + ",\"text\":" + Q(text ?? "") + ",\"app\":" + Q(app) +
               ",\"title\":" + Q(title) + ",\"via\":\"" + via + "\",\"blocked\":" + (blocked ? "true" : "false") + "}";
    }

    static string ReadUia(uint pid)
    {
        try
        {
            AutomationElement el = AutomationElement.FocusedElement;
            if (el == null || el.Current.ProcessId != (int)pid) return null;
            for (int i = 0; el != null && i < 5; i++)
            {
                object p;
                if (el.TryGetCurrentPattern(TextPattern.Pattern, out p))
                {
                    StringBuilder sb = new StringBuilder();
                    foreach (TextPatternRange r in ((TextPattern)p).GetSelection())
                    {
                        if (sb.Length > 0) sb.Append("\n");
                        sb.Append(r.GetText(500000));
                    }
                    string s = sb.ToString();
                    if (s.Trim().Length > 0) return s;
                }
                el = TreeWalker.RawViewWalker.GetParent(el);
            }
        }
        catch { }
        return null;
    }

    static string CopyFallback()
    {
        // Wait (briefly) for the user to let go of Alt/Shift/Win, e.g. after a hotkey,
        // so the app sees a clean Ctrl+C.
        Stopwatch sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < 1200 && (Down(VK_MENU) || Down(VK_SHIFT) || Down(VK_LWIN) || Down(VK_RWIN) || Down(VK_CONTROL)))
            Thread.Sleep(15);

        DataObject backup = Backup();
        uint seq = GetClipboardSequenceNumber();
        keybd_event(VK_CONTROL, 0, 0, UIntPtr.Zero);
        keybd_event(0x43, 0, 0, UIntPtr.Zero);
        keybd_event(0x43, 0, 2, UIntPtr.Zero);
        keybd_event(VK_CONTROL, 0, 2, UIntPtr.Zero);

        sw.Restart();
        while (sw.ElapsedMilliseconds < 700 && GetClipboardSequenceNumber() == seq) Thread.Sleep(15);
        if (GetClipboardSequenceNumber() == seq) return ""; // nothing was copied: nothing selected

        Thread.Sleep(40);
        string text = "";
        for (int i = 0; i < 10; i++)
        {
            try { text = Clipboard.ContainsText() ? Clipboard.GetText(TextDataFormat.UnicodeText) : ""; break; }
            catch { Thread.Sleep(30); }
        }
        Restore(backup);
        return text;
    }

    static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }

    static DataObject Backup()
    {
        DataObject copy = new DataObject();
        for (int i = 0; i < 10; i++)
        {
            try
            {
                IDataObject cur = Clipboard.GetDataObject();
                if (cur == null) return copy;
                foreach (string f in cur.GetFormats(false))
                {
                    try { object d = cur.GetData(f, false); if (d != null) copy.SetData(f, false, d); } catch { }
                }
                return copy;
            }
            catch { Thread.Sleep(30); }
        }
        return null; // could not read it: leave the clipboard alone afterwards
    }

    static void Restore(DataObject backup)
    {
        if (backup == null) return;
        try
        {
            if (backup.GetFormats(false).Length == 0) Clipboard.Clear();
            else Clipboard.SetDataObject(backup, true, 10, 30);
        }
        catch { }
    }

    // ---------- output ----------
    static void Emit(string json)
    {
        lock (OutLock) { Console.Out.Write(json + "\n"); Console.Out.Flush(); }
    }

    static string Q(string s)
    {
        if (s == null) return "\"\"";
        StringBuilder sb = new StringBuilder(s.Length + 8);
        sb.Append('"');
        foreach (char c in s)
        {
            if (c == '"') sb.Append("\\\"");
            else if (c == '\\') sb.Append("\\\\");
            else if (c < 0x20 || c > 0x7e) sb.Append("\\u").Append(((int)c).ToString("x4"));
            else sb.Append(c);
        }
        return sb.Append('"').ToString();
    }
}
