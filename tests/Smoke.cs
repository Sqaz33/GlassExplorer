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
        static readonly System.Diagnostics.Stopwatch motion=new System.Diagnostics.Stopwatch();
        static double initialLeft;
        public static void Move(MainWindow window,string step) {
            if(step=="start")initialLeft=window.Left;
            motion.Restart();
            window.Left=initialLeft+(step=="back"?0:15);
        }
        public static double MotionMs() {return motion.Elapsed.TotalMilliseconds;}
        public static void Metrics(string metrics) {
            File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"motion.log"),metrics);
        }
        public static void Grid(CoreWebView2SharedBuffer buffer,int w,int h) {
            var bytes=new byte[w*h*4];
            for(int y=0;y<h;y++)for(int x=0;x<w;x++){
                int i=(y*w+x)*4;
                bool line=x%44<4 || y%44<4;
                bytes[i]=(byte)(line?185:31);
                bytes[i+1]=(byte)(line?210:48);
                bytes[i+2]=(byte)(line?233:65);
                bytes[i+3]=255;
            }
            using(var stream=buffer.OpenStream())stream.Write(bytes,0,bytes.Length);
        }
        public static async System.Threading.Tasks.Task Picture(CoreWebView2 core, string name) {
            if(name!="grid" && name!="settings" && name!="with-wall" && name!="cleared")name="sample";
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




