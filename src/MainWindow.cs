using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Glass {
    sealed class Request {
        public double[] panes {get;set;}
        public double blur {get;set;}
        public int id {get;set;}
        public string action {get;set;}
        public string path {get;set;}
        public string name {get;set;}
        public string[] paths {get;set;}
        public string query {get;set;}
        public bool hidden {get;set;}
    }

    sealed class MainWindow:Window {
        const string Origin="https://glass-explorer.invalid/";
        const string Home=Origin+"web/index.html";
        readonly WebView2CompositionControl view;
        readonly LiveBackdrop backdrop=new LiveBackdrop();
        readonly string initial;
        readonly string consent=Path.Combine(Program.Root,"live.enabled");
        bool liveEnabled, drawing, stopAfterDraw;
        LensWorker lens;
        CoreWebView2SharedBuffer shared;
        readonly bool showSettings;
        readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=Int32.MaxValue};
        CancellationTokenSource pending;
        FileSystemWatcher watcher;
        string folder="";
        bool busy,closed;
        IntPtr Handle {get{return new WindowInteropHelper(this).Handle;}}
        CoreWebView2 Core {get{return view.CoreWebView2;}}

        public MainWindow(string start,bool settings){
            showSettings=settings;
            liveEnabled=File.Exists(consent);
            initial=start;
            Title="Glass Explorer";
            Width=Math.Min(1180,SystemParameters.WorkArea.Width*.95);
            Height=Math.Min(792,SystemParameters.WorkArea.Height*.94);
            MinWidth=720;MinHeight=490;
            WindowStartupLocation=WindowStartupLocation.CenterScreen;
            WindowStyle=WindowStyle.None;
            AllowsTransparency=true;
            Background=Brushes.Transparent;
            ResizeMode=ResizeMode.CanResize;
            view=new WebView2CompositionControl();
            view.DefaultBackgroundColor=System.Drawing.Color.Transparent;
            view.AllowExternalDrop=false;
            var layers=new System.Windows.Controls.Grid();
            layers.Children.Add(backdrop);
            layers.Children.Add(view);
            Content=layers;
            Loaded+=LoadedWindow;
            Closed+=delegate{closed=true;StopLens();if(pending!=null)pending.Cancel();Watch("");view.Dispose();};
            LocationChanged+=delegate {
                if(!IsLoaded || WindowState==WindowState.Minimized)return;
                var area=SystemParameters.WorkArea;
                double x=(Left+ActualWidth/2-area.Left)/area.Width-0.5;
                double y=(Top+ActualHeight/2-area.Top)/area.Height-0.5;
                LiveLens.Rect r;
                if(LiveLens.GetWindowRect(Handle,out r))
                {
                    backdrop.MoveTo(r.Left,r.Top);
                    Notify("pan",new {x,y,left=r.Left,top=r.Top});
                }
            };
            Activated+=delegate{Notify("active",true);};
            Deactivated+=delegate{StopLens();Notify("active",false);};
            StateChanged+=delegate{Notify("state",WindowState==WindowState.Maximized);};
            AllowDrop=true;
            PreviewDragOver+=delegate(object s,DragEventArgs e) {
                e.Effects=folder!=""&&e.Data.GetDataPresent(DataFormats.FileDrop)?DragDropEffects.Copy:DragDropEffects.None;e.Handled=true;
            };
            PreviewDrop+=delegate(object s,DragEventArgs e){
                e.Handled=true;
                var items=e.Data.GetData(DataFormats.FileDrop) as string[];
                if(items!=null&&folder!="")Notify("drop",new {paths=items,to=folder});
            };
        }
        async void LoadedWindow(object sender,RoutedEventArgs e) {
            try {
                string profile=Path.Combine(Program.Root,"Browser");
#if TEST
                profile=Path.Combine(Smoke.Root,"Profile");
#endif
                var env=await CoreWebView2Environment.CreateAsync(null,profile,null);
                await view.EnsureCoreWebView2Async(env);
                Core.Settings.AreDevToolsEnabled=false;
                Core.Settings.AreDefaultContextMenusEnabled=false;
                Core.Settings.AreHostObjectsAllowed=false;
                Core.Settings.IsStatusBarEnabled=false;
                Core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                Core.Settings.IsZoomControlEnabled=false;
                Core.Settings.IsBuiltInErrorPageEnabled=false;
                Core.Settings.IsPasswordAutosaveEnabled=false;
                Core.Settings.IsGeneralAutofillEnabled=false;
                Core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
                Core.WebResourceRequested+=Resource;
                Core.NavigationStarting+=(o,a)=>{a.Cancel=a.Uri!=Home;};
                Core.NewWindowRequested+=(o,a)=>{a.Handled=true;};
                Core.PermissionRequested+=(o,a)=>{a.State=CoreWebView2PermissionState.Deny;};
                Core.DownloadStarting+=(o,a)=>{a.Cancel=true;};
                Core.WebMessageReceived+=delegate(object s,CoreWebView2WebMessageReceivedEventArgs a){
                    if(a.Source!=Home || Core.Source!=Home)return;
                    string msg=a.WebMessageAsJson;
                    Dispatcher.BeginInvoke(new Action(()=>Receive(msg)));
                };
                Core.NavigationCompleted+=delegate(object o,CoreWebView2NavigationCompletedEventArgs a){
                    if(!a.IsSuccess)Program.Fail(new Exception(a.WebErrorStatus.ToString()));
                };
                Core.Navigate(Home);
                view.Focus();
            } catch(Exception ex){Program.Fail(ex);}
        }
        void Resource(object sender,CoreWebView2WebResourceRequestedEventArgs a){
            var env=Core.Environment;
            string url=a.Request.Uri;
            try {
                if(!url.StartsWith(Origin,StringComparison.Ordinal))throw new FileNotFoundException();
                string key=url.Substring(Origin.Length);
                var types=new Dictionary<string,string>{{".html","text/html; charset=utf-8"},{".css","text/css"},{".js","text/javascript"},{".webp","image/webp"},{".woff2","font/woff2"},{".ico","image/x-icon"},{".txt","text/plain"}};
                string type=types[Path.GetExtension(key)];
                byte[] blob=Program.Read(key);
#if TEST
                if(key=="web/index.html")blob=Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(blob).Replace("</body>","<script src=\"smoke.js\"></script></body>"));
#endif
                a.Response=env.CreateWebResourceResponse(new MemoryStream(blob),200,"OK","Content-Type: "+type+
                    "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'none'; form-action 'none'; base-uri 'none'");
            } catch {a.Response=env.CreateWebResourceResponse(null,404,"Not found","");}
        }

        void Post(object message){
            if(!closed && Core!=null && Core.Source==Home)Core.PostWebMessageAsJson(json.Serialize(message));
        }
        void Notify(string topic,object value){Post(new {topic,value});}
        async void Receive(string msg){
            Request request=null;
            try {
                request=json.Deserialize<Request>(msg);
                var value=await HandleRequest(request);
                Post(new {id=request.id,value});
            }catch(Exception ex){
                if(request!=null)Post(new {id=request.id,error=ex.GetBaseException().Message});
            }
        }

        void Watch(string path){
            if(watcher!=null){watcher.Dispose();watcher=null;}
            folder=path;
            if(path=="")return;
            try{
                watcher=new FileSystemWatcher(path);
                FileSystemEventHandler changed=(o,e)=>Dispatcher.BeginInvoke(new Action(()=>{if(path==folder)Notify("changed",path);}));
                watcher.Changed+=changed;watcher.Created+=changed;watcher.Deleted+=changed;
                watcher.Renamed+=(o,e)=>changed(o,e);
                watcher.EnableRaisingEvents=true;
            }catch(IOException){}catch(UnauthorizedAccessException){}catch(ArgumentException){}
        }
        void Maximize(){
            if(WindowState==WindowState.Maximized)WindowState=WindowState.Normal;
            else{
                var a=System.Windows.Forms.Screen.FromHandle(Handle).WorkingArea;
                var m=PresentationSource.FromVisual(this).CompositionTarget.TransformFromDevice;
                MaxWidth=a.Width*m.M11;MaxHeight=a.Height*m.M22;
                WindowState=WindowState.Maximized;
            }
        }
        [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool ReleaseCapture();
        [System.Runtime.InteropServices.DllImport("user32.dll")]static extern IntPtr SendMessage(IntPtr hwnd,int message,IntPtr wp,IntPtr lp);

        void StopLens() {
            backdrop.Clear();
            if(!closed)Title="Glass Explorer";
            if(drawing){stopAfterDraw=true;return;}
            if(lens!=null){lens.Dispose();lens=null;}
            if(shared!=null){shared.Dispose();shared=null;}
        }

        async Task<object> Frame(bool fixture,Request request) {
            if(drawing || closed || (!fixture && (!liveEnabled || !IsActive || WindowState==WindowState.Minimized)))return false;
            if(!fixture && (request.panes==null || request.panes.Length!=10))return false;
            LiveLens.Rect rect;
            if(!LiveLens.GetWindowRect(Handle,out rect))return false;
            int w=rect.Right-rect.Left,h=rect.Bottom-rect.Top;
            if(w<=0 || h<=0 || (long)w*h>16777216)return false;
            drawing=true;
            try {
                ulong size=(ulong)w*(ulong)h*4;
                if(shared==null || shared.Size!=size) {
                    if(shared!=null)shared.Dispose();
                    shared=Core.Environment.CreateSharedBuffer(size);
                }
#if TEST
                if(fixture)Smoke.Grid(shared,w,h);
                else
#endif
                {
                    if(lens==null)lens=new LensWorker();
                    if(!await lens.Draw(Handle,rect,shared.Buffer,Math.Max(0,Math.Min(96,request.blur)))){stopAfterDraw=true;return false;}
                }
                if(closed || stopAfterDraw || Core.Source!=Home)return false;
                // The window can move while the worker is capturing. The source
                // origin belongs to the texture, not the current window.
                LiveLens.Rect now;
                if(!LiveLens.GetWindowRect(Handle,out now))return false;
                if(!fixture)backdrop.Present(lens.Filter,rect,now,request.panes);
                var meta=new {w,h,native=!fixture,srcX=rect.Left,srcY=rect.Top,left=now.Left,top=now.Top};
                Core.PostSharedBufferToScript(shared,CoreWebView2SharedBufferAccess.ReadOnly,json.Serialize(meta));
                return true;
            } catch(Exception) {stopAfterDraw=true;return false;}
            finally {drawing=false;if(stopAfterDraw){stopAfterDraw=false;StopLens();}}
        }

        async Task<object> HandleRequest(Request r) {
            string p=r.path??"";
            switch(r.action){
#if TEST
                case "smokeready": await Smoke.Ready(this,Core);return Smoke.Root;
                case "picture":await Smoke.Picture(Core,r.name);return null;
                case "smokeend": Smoke.End(r.name);return null;
                case "grid":return await Frame(true,r);
                case "motion":Smoke.Move(this,r.name);return null;
                case "elapsed":return Smoke.MotionMs();
                case "metrics":Smoke.Metrics(r.name);return null;
#endif
                case "live":
                    if(r.name=="on")File.WriteAllText(consent,"1");
                    else {StopLens();File.Delete(consent);}
                    liveEnabled=r.name=="on";
                    return liveEnabled;
                case "lensReady":if(liveEnabled && IsActive && shared!=null)Title="Glass Explorer · Живая линза";return null;
                case "stopLens":StopLens();return null;
                case "frame":return await Frame(false,r);
                case "init":return new {initial,showSettings,liveEnabled,active=IsActive,folders=Files.Folders(),max=WindowState==WindowState.Maximized};
                case "home":
                    if(pending!=null)pending.Cancel();
                    Watch("");
                    return await Task.Run(()=>Files.Drives());
                case "cancel":if(pending!=null)pending.Cancel();return null;
                case "virtual":if(pending!=null)pending.Cancel();Watch("");return null;
                case "list":{
                    if(pending!=null)pending.Cancel();
                    var token=(pending=new CancellationTokenSource()).Token;
                    object list=await Task.Run(()=>Files.List(p,r.query,r.hidden,token));
                    token.ThrowIfCancellationRequested();
                    if(!closed&&folder!=p)Watch(p);
                    return list;
                }
                case "lookup":return await Task.Run(()=>r.paths.Select(Entry.Lookup).Where(o=>o!=null).ToArray());
                case "wallpaper":return await Task.Run(()=>Files.Wallpaper());
                case "thumb":return await Task.Run(()=>Shell.Thumbnail(p,r.name=="large"?640:100));
                case "open":Shell.Open(Handle,p,false);break;
                case "props":Shell.Open(Handle,p,true);break;
                case "explorer":Shell.Explorer(p);break;
                case "system":Shell.Menu(p,Handle);break;
                case "clipboard":{
                    var paths=new StringCollection();
                    paths.AddRange(r.paths.Select(Shell.Full).ToArray());
                    var data=new DataObject();data.SetFileDropList(paths);
                    data.SetData("Preferred DropEffect",new MemoryStream(BitConverter.GetBytes(r.name=="cut"?2:1)));
                    Clipboard.SetDataObject(data,true);break;
                }
                case "paste":{
                    var list=Clipboard.GetFileDropList().Cast<string>().ToArray();
                    var effect=Clipboard.GetData("Preferred DropEffect") as MemoryStream;
                    bool cut=effect!=null&&effect.Length>=4&&BitConverter.ToInt32(effect.ToArray(),0)==2;
                    if(list.Length==0)throw new InvalidOperationException("В буфере обмена нет файлов.");
                    return new {paths=list,cut};
                }
                case "drag":{
                    var files=new StringCollection();files.AddRange(r.paths.Select(Shell.Full).ToArray());
                    var d=new DataObject();d.SetFileDropList(files);
                    DragDrop.DoDragDrop(view,d,DragDropEffects.Copy);break;
                }
                case "create":case "mkdir":case "move":case "copy":case "rename":case "delete":{
                    if(busy)throw new InvalidOperationException("Дождитесь окончания операции.");
                    busy=true;
                    try{
                        if(r.action=="delete" && MessageBox.Show(this,
                            "Удалить выбранные объекты ("+r.paths.Length+")?\n\n"+String.Join("\n",r.paths.Take(3))+
                            "\n\nЕсли корзина недоступна, Windows может удалить данные без возможности восстановления.",
                            Title,MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)!=MessageBoxResult.Yes)
                            throw new OperationCanceledException("Удаление отменено.");
                        Shell.Run(Handle,r.action,r.paths,p,r.name);
                    } finally {busy=false;}
                    break;
                }
                case "moveWindow":if(WindowState==WindowState.Normal && Mouse.LeftButton==MouseButtonState.Pressed){ReleaseCapture();DragMove();}break;
                case "resize":
                    int code;
                    if(WindowState==WindowState.Normal && Int32.TryParse(r.name,out code)&&code>=1&&code<=8&&Mouse.LeftButton==MouseButtonState.Pressed){
                        ReleaseCapture();SendMessage(Handle,0x112,(IntPtr)(0xF000+code),IntPtr.Zero);
                    }
                    break;
                case "max":Maximize();break;
                case "min":WindowState=WindowState.Minimized;break;
                case "close":if(!busy)Close();break;
                default:throw new InvalidOperationException("Неизвестная команда.");
            }
            return true;
        }
    }
}

