namespace PSCorpDesktop;

internal static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        using var mutex = new Mutex(true, "PSCorpDesktop_SingleInstance", out bool first);
        if (!first) { NativeSignal.SignalShow(); return; }
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm(args.Contains("--tray")));
    }
}

internal static class NativeSignal
{
    public const string Name = "PSCorpDesktop_Show";
    public static void SignalShow() { try { using var ev = EventWaitHandle.OpenExisting(Name); ev.Set(); } catch { } }
}
