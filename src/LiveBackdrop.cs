using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Glass {
    // The blurred interior stays in screen space. Only the optical rim and
    // foreground controls need to travel through the browser compositor.
    sealed class LiveBackdrop:FrameworkElement {
        WriteableBitmap pixels;
        LiveLens.Rect source;
        readonly TranslateTransform offset=new TranslateTransform();
        string shape;
        public LiveBackdrop() {
            IsHitTestVisible=false;
            RenderOptions.SetBitmapScalingMode(this,BitmapScalingMode.Linear);
        }
        public void Clear() {
            pixels=null;
            shape=null;
            Clip=null;
            InvalidateVisual();
        }
        public void MoveTo(int left,int top) {
            if(pixels==null)return;
            var scale=VisualTreeHelper.GetDpi(this);
            offset.X=(source.Left-left)/scale.DpiScaleX;
            offset.Y=(source.Top-top)/scale.DpiScaleY;
        }
        public void Present(LensFilter filter,LiveLens.Rect capture,LiveLens.Rect now,double[] panes) {
            if(pixels==null || pixels.PixelWidth!=filter.Width || pixels.PixelHeight!=filter.Height)
                pixels=new WriteableBitmap(filter.Width,filter.Height,96,96,PixelFormats.Bgr32,null);
            pixels.WritePixels(new Int32Rect(0,0,filter.Width,filter.Height),filter.Result,filter.Width*4,0);
            string key=String.Join("|",panes);
            if(key!=shape) {
                var clip=new GeometryGroup {FillRule=FillRule.Nonzero};
                for(int i=0;i<panes.Length;i+=5) {
                    var r=new Rect(panes[i],panes[i+1],panes[i+2],panes[i+3]);
                    clip.Children.Add(new RectangleGeometry(r,panes[i+4],panes[i+4]));
                }
                clip.Freeze();
                Clip=clip;
                shape=key;
            }
            source=capture;
            InvalidateVisual();
            MoveTo(now.Left,now.Top);
        }
        protected override void OnRender(DrawingContext dc) {
            if(pixels==null)return;
            var scale=VisualTreeHelper.GetDpi(this);
            dc.PushTransform(offset);
            dc.DrawImage(pixels,new Rect(0,0,
                (source.Right-source.Left)/scale.DpiScaleX,(source.Bottom-source.Top)/scale.DpiScaleY));
            dc.Pop();
        }
    }

    // Worker-owned buffers. Downsample by area before applying a separable
    // Gaussian. Keep the original frame untouched for refraction in WebGL.
    sealed class LensFilter {
        int[] source,tmp,output;
        public int Width,Height;
        public int[] Result {get{return output;}}
        static void Reserve(ref int[] a,int count) {
            if(a==null || a.Length<count)a=new int[count];
        }
        public void Apply(IntPtr frame,int w,int h,double radius) {
            int scale=radius>=12?8:radius>=5?4:radius>=2?2:1;
            Width=(w+scale-1)/scale;
            Height=(h+scale-1)/scale;
            Reserve(ref output,Width*Height);
            if(radius<=0) {
                Marshal.Copy(frame,output,0,w*h);
                return;
            }
            Reserve(ref source,w*h);
            Reserve(ref tmp,Width*Height);
            Marshal.Copy(frame,source,0,w*h);
            for(int y=0;y<Height;y++) {
                int endY=Math.Min(h,(y+1)*scale);
                for(int x=0;x<Width;x++) {
                    int endX=Math.Min(w,(x+1)*scale);
                    int r=0,g=0,b=0;
                    for(int j=y*scale;j<endY;j++)
                        for(int k=j*w+x*scale;k<j*w+endX;k++){
                            int c=source[k];
                            r+=(c>>16)&255;g+=(c>>8)&255;b+=c&255;
                        }
                    int n=(endX-x*scale)*(endY-y*scale);
                    output[y*Width+x]=((r/n)<<16)|((g/n)<<8)|(b/n);
                }
            }
            double sigma=Math.Max(.65,radius*.85/scale);
            int steps=Math.Min(24,(int)Math.Ceiling(3*sigma));
            var weights=new int[steps*2+1];
            int total=0;
            for(int i=-steps;i<=steps;i++){
                int v=(int)Math.Round(4096*Math.Exp(-i*i/(2*sigma*sigma)));
                weights[i+steps]=v;total+=v;
            }
            Pass(output,tmp,Width,Height,weights,total,steps);
            Pass(tmp,output,Height,Width,weights,total,steps);
        }
        // Transposing after each pass keeps the inner loop contiguous.
        static void Pass(int[] input,int[] result,int width,int height,int[] weights,int sum,int steps) {
            for(int y=0;y<height;y++)for(int x=0;x<width;x++) {
                int r=sum/2,g=sum/2,b=sum/2;
                for(int i=0;i<weights.Length;i++) {
                    int k=x+i-steps;
                    int c=input[y*width+(k<0?0:k>=width?width-1:k)],a=weights[i];
                    r+=((c>>16)&255)*a;g+=((c>>8)&255)*a;b+=(c&255)*a;
                }
                result[x*height+y]=((r/sum)<<16)|((g/sum)<<8)|(b/sum);
            }
        }
    }
}
