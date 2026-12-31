using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Threading;

namespace Glass {
    // Keep the synchronous magnifier callback off the file manager's UI thread.
    sealed class LensWorker:IDisposable {
        readonly Thread thread;
        readonly TaskCompletionSource<Dispatcher> started=new TaskCompletionSource<Dispatcher>();
        LiveLens lens;
        public readonly LensFilter Filter=new LensFilter();
        public LensWorker() {
            thread = new Thread(delegate() {
                started.SetResult(Dispatcher.CurrentDispatcher);
                try {Dispatcher.Run();}
                finally {if(lens!=null)lens.Dispose();}
            });
            thread.IsBackground=true;
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
        }
        public Task<bool> Draw(IntPtr window, LiveLens.Rect rect,IntPtr buffer,double radius) {
            return started.Task.Result.InvokeAsync(new Func<bool>(delegate {
                if(lens==null)lens=new LiveLens(window);
                if(!lens.Draw(rect,buffer))return false;
                Filter.Apply(buffer,rect.Right-rect.Left,rect.Bottom-rect.Top,radius);
                return true;
            })).Task;
        }
        public void Dispose() {
            started.Task.Result.BeginInvokeShutdown(DispatcherPriority.Background);
        }
    }

    // The source rectangle follows the app's physical bounds and excludes the app itself.
    sealed class LiveLens:IDisposable {
        [StructLayout(LayoutKind.Sequential)]
        public struct Rect { public int Left,Top,Right,Bottom; }
        [StructLayout(LayoutKind.Sequential)]
        struct Header {
            public int Width,Height;
            public Guid Format;
            public int Stride,Offset;
            public UIntPtr Size;
        }
        delegate bool ImageCallback(IntPtr hwnd,IntPtr src,Header info,IntPtr dest,Header destInfo,Rect unclipped,Rect clipped,IntPtr dirty);
        [DllImport("Magnification.dll")] static extern bool MagInitialize();
        [DllImport("Magnification.dll")] static extern bool MagUninitialize();
        [DllImport("Magnification.dll")] static extern bool MagSetWindowSource(IntPtr mag,Rect rect);
        [DllImport("Magnification.dll")] static extern bool MagSetWindowFilterList(IntPtr mag,int mode,int count,IntPtr[] windows);
        [DllImport("Magnification.dll")] static extern bool MagSetImageScalingCallback(IntPtr mag,ImageCallback receive);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(uint ex,string name,string title,uint style,int x,int y,int w,int h,IntPtr owner,IntPtr menu,IntPtr instance,IntPtr param);
        [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window,int command);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int w,int h,int flags);
        [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window,out Rect rect);
        [DllImport("kernel32.dll",EntryPoint="RtlMoveMemory")] static extern void Copy(IntPtr dest,IntPtr src,UIntPtr size);
        readonly ImageCallback callback;
        IntPtr host,mag,target;
        int width,height;
        bool initialized,received;
        public LiveLens(IntPtr window) {
            callback=Receive;
            try {
                initialized=MagInitialize();
                if(!initialized)throw new InvalidOperationException();
                host=CreateWindowEx(0x80000|0x80|0x08000000,"Static","",0x80000000,0,0,1,1,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
                if(host==IntPtr.Zero)throw new InvalidOperationException();
                mag=CreateWindowEx(0,"Magnifier","",0x40000000,0,0,1,1,host,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
                if(mag==IntPtr.Zero || !MagSetWindowFilterList(mag,0,1,new[]{window}) ||
                   !MagSetImageScalingCallback(mag,callback))throw new InvalidOperationException();
                ShowWindow(mag,5);
            } catch {Dispose();throw;}
        }
        bool Receive(IntPtr hwnd,IntPtr src,Header info,IntPtr dest,Header destInfo,Rect unclipped,Rect clipped,IntPtr dirty) {
            if(target==IntPtr.Zero || src==IntPtr.Zero || info.Width!=width || info.Height!=height ||
               info.Stride!=width*4 || info.Offset!=0 || info.Size.ToUInt64()<(ulong)width*(ulong)height*4)return true;
            Copy(target,src,(UIntPtr)(uint)(width*height*4));
            received=true;
            return true;
        }
        public bool Draw(Rect rect,IntPtr buffer) {
            int w=rect.Right-rect.Left,h=rect.Bottom-rect.Top;
            if(width!=w || height!=h) {
                if(!SetWindowPos(mag,IntPtr.Zero,0,0,w,h,0x16))return false;
                width=w;height=h;
            }
            received=false;
            target=buffer;
            try {return MagSetWindowSource(mag,rect) && received;}
            finally {target=IntPtr.Zero;}
        }
        public void Dispose() {
            if(mag!=IntPtr.Zero)MagSetImageScalingCallback(mag,null);
            if(host!=IntPtr.Zero)DestroyWindow(host);
            host=mag=IntPtr.Zero;
            if(initialized)MagUninitialize();
            initialized=false;
        }
    }
}
