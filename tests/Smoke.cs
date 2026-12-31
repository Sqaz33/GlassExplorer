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
            CheckBackdrop(buffer,w,h);
        }
        // Exercise the real WPF background with a generated grid only.
        static void CheckBackdrop(CoreWebView2SharedBuffer buffer,int w,int h) {
            var filter=new LensFilter();
            filter.Apply(buffer.Buffer,w,h,8);
            var layer=new LiveBackdrop();
            var size=new System.Windows.Size(w,h);
            var source=new LiveLens.Rect {Left=20,Top=30,Right=20+w,Bottom=30+h};
            layer.Measure(size);
            layer.Arrange(new System.Windows.Rect(size));
            layer.Present(filter,source,source,new double[]{90,6,w-96,h-12,34,6,30,68,h-60,34});
            var first=Row(layer,w,h);
            if(first[80*4+3]!=0 || first[160*4+3]!=255)throw new Exception("Backdrop outside panes");
            int min=255,max=0;
            for(int i=160;i<320;i++) {
                min=Math.Min(min,(int)first[i*4]);
                max=Math.Max(max,(int)first[i*4]);
            }
            if(max-min>=95 || max-min<2)throw new Exception("Bad native blur contrast");
            foreach(int delta in new[]{23,-23,0}){
                layer.MoveTo(source.Left+delta,source.Top);
                var moved=Row(layer,w,h);
                for(int i=160;i<320;i++)if(Math.Abs(moved[i*4]-first[(i+delta)*4])>2)
                    throw new Exception("Backdrop drift");
            }
            layer.Clear();
            if(Row(layer,w,h)[160*4+3]!=0)throw new Exception("Stale native layer");
        }
        static byte[] Row(LiveBackdrop layer,int w,int h) {
            layer.UpdateLayout();
            var bmp=new System.Windows.Media.Imaging.RenderTargetBitmap(w,h,96,96,System.Windows.Media.PixelFormats.Pbgra32);
            bmp.Render(layer);
            var row=new byte[w*4];
            bmp.CopyPixels(new System.Windows.Int32Rect(0,110,w,1),row,w*4,0);
            return row;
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




