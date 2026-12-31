using System;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Security.Cryptography;
using System.Runtime.CompilerServices;
using Microsoft.Web.WebView2.Core;

[assembly: AssemblyTitle("Glass Explorer")]
[assembly: AssemblyVersion("0.1.0.6")]
[assembly: AssemblyInformationalVersion("0.1.0-beta.6")]
[assembly: AssemblyProduct("Glass Explorer")]

namespace Glass {
    static class Program {
#if TEST
        internal static readonly string Root = Smoke.Root;
#else
        internal static readonly string Root = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GlassExplorer"
        );
#endif
        internal static byte[] Read(string name) {
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) {
                if (s == null) throw new FileNotFoundException(name);
                using (var b = new MemoryStream()) { s.CopyTo(b); return b.ToArray(); }
            }
        }

        [STAThread]
        static void Main(string[] args) {
            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs a) {
                var name = new AssemblyName(a.Name).Name;
                if (name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.Wpf")
                    return Assembly.Load(Read(name + ".dll"));
                return null;
            };
            try { Start(args); } catch (Exception ex) { Fail(ex); }
        }

        internal static void Fail(Exception ex) {
#if TEST
            Smoke.End(ex.ToString());
#else
            MessageBox.Show("Не удалось запустить Glass Explorer. Проверьте установку Microsoft Edge WebView2 Runtime.\n\n" +
                ex.GetBaseException().Message, "Glass Explorer", MessageBoxButton.OK, MessageBoxImage.Error);
            if (Application.Current != null) Application.Current.Shutdown(1);
#endif
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Start(string[] args) {
#if TEST
            Smoke.Init();
#endif
            const string loader = "WebView2Loader.dll";
            byte[] binary = Read(loader);
            using (var sha = SHA256.Create()) {
                string hash = BitConverter.ToString(sha.ComputeHash(binary));
                string dir = Path.Combine(Root, "runtime", hash.Substring(0, 23));
                Directory.CreateDirectory(dir);
                string target = Path.Combine(dir, loader);
                if (!File.Exists(target)) {
                    try {
                        using (var f = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            f.Write(binary, 0, binary.Length);
                    } catch (IOException) { if (!File.Exists(target)) throw; }
                }
                using (var f = File.OpenRead(target)) {
                    if (BitConverter.ToString(sha.ComputeHash(f)) != hash)
                        throw new InvalidDataException("Проверка WebView2Loader.dll не пройдена.");
                    CoreWebView2Environment.SetLoaderDllFolderPath(dir);
                    CoreWebView2Environment.GetAvailableBrowserVersionString(null);
                }
            }
            var app = new Application();
            bool settings=args.Length==1 && args[0]=="--settings";
            string initial=!settings && args.Length==1 && Directory.Exists(args[0]) ? Path.GetFullPath(args[0]) : "";
            app.Run(new MainWindow(initial,settings));
        }
    }
}

