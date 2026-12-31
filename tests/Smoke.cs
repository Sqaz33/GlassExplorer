using System;
using System.IO;
using System.Threading;
using Microsoft.Web.WebView2.Core;

namespace Glass {
    static class Smoke {
        public static string Root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"fixture-"+Guid.NewGuid().ToString("N"));
        static Timer deadline;
        public static void End(string text){
            File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"result.log"),text);
            Environment.Exit(text=="PASS"?0:1);
        }
        public static void Init(){
            Directory.CreateDirectory(Root);
            File.WriteAllText(Path.Combine(Root,"example.txt"),"test");
            deadline=new Timer(s=>End("Timeout"),null,60000,Timeout.Infinite);
        }
        public static async System.Threading.Tasks.Task Picture(CoreWebView2 core, string name) {
            if(name!="settings" && name!="with-wall" && name!="cleared")name="sample";
            using(var f=File.Create(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,name+".png")))
                await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
        }
        public static async System.Threading.Tasks.Task Ready(MainWindow window,CoreWebView2 core){
            if(deadline==null)throw new Exception();
            File.WriteAllBytes(Path.Combine(Root,"thumbnail.png"),Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII="));
            using(var f=File.Create(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"screen.png")))
                await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
            File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"state.log"),await core.ExecuteScriptAsync("JSON.stringify([document.body.className,innerWidth,innerHeight,document.body.scrollHeight,document.querySelector('canvas').dataset.error,document.querySelector('section').offsetWidth,document.body.scrollWidth,Boolean(document.createElement('canvas').getContext('webgl2')),matchMedia('(prefers-reduced-transparency:reduce)').matches])"));
        }
    }
}




