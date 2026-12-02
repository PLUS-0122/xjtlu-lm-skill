using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Management;

// Edge can replace its launcher. Resolve the dedicated profile's current browser process.
class WindowControl {
    delegate bool Visit(IntPtr h, IntPtr data);
    [DllImport("user32")] static extern bool EnumWindows(Visit callback, IntPtr data);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder name, int size);
    [DllImport("user32")] static extern bool ShowWindowAsync(IntPtr h, int how);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32")] static extern bool PostMessage(IntPtr h, uint message, IntPtr w, IntPtr l);
    [DllImport("shell32",CharSet=CharSet.Unicode)] static extern IntPtr CommandLineToArgvW(string line,out int count);
    [DllImport("kernel32")] static extern IntPtr LocalFree(IntPtr p);
    static bool UsesProfile(string line,string profile,bool headlessOnly) {
        if (String.IsNullOrEmpty(line)) return false;
        int count; IntPtr argv=CommandLineToArgvW(line,out count);
        if (argv==IntPtr.Zero) return false;
        try {
            bool match=false, headless=false;
            for(int i=1;i<count;i++) {
                string arg=Marshal.PtrToStringUni(Marshal.ReadIntPtr(argv,i*IntPtr.Size));
                if (arg.StartsWith("--type=",StringComparison.OrdinalIgnoreCase)) return false;
                if (arg == "--headless=new") headless=true;
                if (String.Equals(arg,"--user-data-dir="+profile,StringComparison.OrdinalIgnoreCase)) match=true;
            }
            return match && (!headlessOnly || headless);
        } finally { LocalFree(argv); }
    }
    static int Main(string[] args) {
        if (args.Length != 2) return 2;
        var owners=new HashSet<uint>();
        using (var search=new ManagementObjectSearcher("SELECT ProcessId,CommandLine FROM Win32_Process WHERE Name='msedge.exe'"))
        using (var list=search.Get()) foreach(ManagementObject p in list) {
            if(UsesProfile(p["CommandLine"] as string,args[0],args[1]=="stop-headless")) owners.Add((uint)p["ProcessId"]);
        }
        if (args[1]=="stop-headless") foreach (uint owner in owners) {
            try { using(var p=System.Diagnostics.Process.GetProcessById((int)owner)) p.Kill(); }
            catch(ArgumentException) {} catch(InvalidOperationException) {}
        }
        int count = 0, visible = 0;
        EnumWindows(delegate(IntPtr h, IntPtr unused) {
            uint owner; GetWindowThreadProcessId(h, out owner);
            if (!owners.Contains(owner)) return true;
            var name = new StringBuilder(80); GetClassName(h, name, name.Capacity);
            if (name.ToString() != "Chrome_WidgetWin_1") return true;
            count++;
            if (IsWindowVisible(h)) visible++;
            if (args[1] == "hide") ShowWindowAsync(h, 0);
            else if (args[1] == "show") ShowWindowAsync(h, 9);
            else if (args[1] == "close") PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero);
            return true;
        }, IntPtr.Zero);
        Console.WriteLine(count + " " + visible + " " + owners.Count);
        return 0;
    }
}
