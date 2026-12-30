using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Diagnostics;
using Ptr = System.IntPtr;

namespace Glass {
    internal static partial class Shell {
        [ComImport, Guid("947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IFileOperation {
            void Advise(Ptr sink,out uint cookie);
            void Unadvise(uint cookie);
            void SetOperationFlags(uint flags);
            void SetProgressMessage(Ptr text);
            void SetProgressDialog(Ptr value);
            void SetProperties(Ptr value);
            void SetOwnerWindow(Ptr hwnd);
            void ApplyPropertiesToItem(Ptr item);
            void ApplyPropertiesToItems(Ptr items);
            void RenameItem(Ptr item,[MarshalAs(UnmanagedType.LPWStr)] string name,Ptr sink);
            void RenameItems(Ptr items,Ptr name);
            void MoveItem(Ptr item,Ptr to,[MarshalAs(UnmanagedType.LPWStr)] string name,Ptr sink);
            void MoveItems(Ptr items,Ptr to);
            void CopyItem(Ptr item,Ptr to,[MarshalAs(UnmanagedType.LPWStr)] string name,Ptr sink);
            void CopyItems(Ptr items,Ptr to);
            void DeleteItem(Ptr item,Ptr sink);
            void DeleteItems(Ptr items);
            void NewItem(Ptr dir,uint attr,[MarshalAs(UnmanagedType.LPWStr)] string name,Ptr template,Ptr sink);
            void PerformOperations();
            void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
        }
        [DllImport("shell32.dll",CharSet=CharSet.Unicode,PreserveSig=false)]
        static extern void SHCreateItemFromParsingName(string path,Ptr ctx,ref Guid iid,out Ptr item);

        static Ptr Item(string path) {
            var id = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE");
            Ptr obj;
            SHCreateItemFromParsingName(path,Ptr.Zero,ref id,out obj);
            return obj;
        }

        public static string Full(string path) {
            if (String.IsNullOrWhiteSpace(path) || path.StartsWith(@"\\?\") || path.StartsWith(@"\\.\") ||
                !(path.StartsWith(@"\\") || (path.Length>=3 && Char.IsLetter(path[0]) && path[1]==':' && path[2]=='\\')))
                throw new ArgumentException("Введите полный путь к папке или файлу.");
            string s=Path.GetFullPath(path);
            if(s.IndexOf(':',2)>=0)throw new ArgumentException("Некорректный путь.");
            return s.Length<=Path.GetPathRoot(s).Length?s:s.TrimEnd('\\');
        }

        public static void CheckName(string v) {
            if(String.IsNullOrWhiteSpace(v)||v.Length>255||v.Trim()!=v||v.EndsWith(".")||
               v.IndexOfAny(Path.GetInvalidFileNameChars())!=-1||
               System.Text.RegularExpressions.Regex.IsMatch(v,@"^(CON|AUX|NUL|PRN|COM[1-9]|LPT[1-9])(\.|$)",System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                throw new ArgumentException("Выберите допустимое имя без служебных символов и точки в конце.");
        }

        public static void Run(Ptr hwnd,string verb,string[] paths,string target,string name) {
            bool add=verb=="mkdir"||verb=="create";
            if(!(add||verb=="copy"||verb=="move"||verb=="rename"||verb=="delete"))throw new ArgumentException();
            if(!add&&(paths==null||paths.Length==0))throw new ArgumentException("Выберите объект.");
            if(add||verb=="rename")CheckName(name);
            var zero=Ptr.Zero;
            var op=(IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3AD05575-8857-4850-9277-11B85BDB8E09")));
            Ptr dest=zero;
            try {
                op.SetOwnerWindow(hwnd);
                // Allow shell undo where supported. Leave collision and error dialogs enabled.
                uint flags=0x40|0x200;
                if(verb=="delete")flags|=0x80000; // FOFX_RECYCLEONDELETE
                if(verb=="copy"&&Array.TrueForAll(paths,p=>String.Equals(Path.GetDirectoryName(p),target,StringComparison.OrdinalIgnoreCase)))flags|=8;
                op.SetOperationFlags(flags);
                if(add||verb=="copy"||verb=="move"){
                    if(!Directory.Exists(Full(target)))throw new DirectoryNotFoundException(target);
                    dest=Item(Full(target));
                }
                if(add)op.NewItem(dest,verb=="mkdir"?16u:128u,name,zero,zero);
                else foreach(string raw in paths){
                    var path=Full(raw);
                    if(String.Equals(Path.GetPathRoot(path).TrimEnd('\\'),path.TrimEnd('\\'),StringComparison.OrdinalIgnoreCase))
                        throw new InvalidOperationException("Операции с корнем диска запрещены.");
                    if(verb=="move"&&String.Equals(Path.GetDirectoryName(path),target,StringComparison.OrdinalIgnoreCase))continue;
                    Ptr src=Item(path);
                    try {
                        switch(verb){
                            case "rename": op.RenameItem(src,name,zero);break;
                            case "copy": op.CopyItem(src,dest,null,zero);break;
                            case "move": op.MoveItem(src,dest,null,zero);break;
                            case "delete": op.DeleteItem(src,zero);break;
                        }
                    } finally {Marshal.Release(src);}
                }
                op.PerformOperations();
                bool aborted;op.GetAnyOperationsAborted(out aborted);
                if(aborted)throw new OperationCanceledException("Операция отменена или выполнена частично.");
            } finally {if(dest!=zero)Marshal.Release(dest);Marshal.FinalReleaseComObject(op);}
        }

        [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        static extern bool SHObjectProperties(Ptr owner,uint type,string path,string page);

        public static void Open(Ptr hwnd,string path,bool properties){
            path=Full(path);
            if(!File.Exists(path)&&!Directory.Exists(path))throw new FileNotFoundException("Объект больше не доступен.");
            if(properties){
                if(!SHObjectProperties(hwnd,2,path,null))throw new InvalidOperationException("Не удалось открыть свойства объекта.");
                return;
            }
            Process.Start(new ProcessStartInfo {FileName=path,UseShellExecute=true});
        }
        public static void Explorer(string folder){
            string exe=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
            string args="shell:MyComputerFolder";
            if(folder=="bin")args="shell:RecycleBinFolder";
            else if(!String.IsNullOrEmpty(folder)){
                string p=Full(folder);
                if(!File.Exists(p)&&!Directory.Exists(p))throw new FileNotFoundException("Объект больше не доступен.");
                args=(Directory.Exists(p)?"":"/select,")+"\""+(p.EndsWith("\\")?p+".":p)+"\"";
            }
            Process.Start(new ProcessStartInfo(exe,args){UseShellExecute=false});
        }

        [ComImport,Guid("BCC18B79-BA16-442F-80C4-8A59C30C463B"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IImageFactory { void GetImage(Size size,uint flags,out Ptr bitmap); }
        [DllImport("gdi32.dll")]static extern bool DeleteObject(Ptr h);
        public static string Thumbnail(string path,int size){
            Guid iid=typeof(IImageFactory).GUID;
            Ptr p=Ptr.Zero,bmp=Ptr.Zero;
            IImageFactory factory=null;
            try {
                path=Full(path);
                if((File.GetAttributes(path)&FileAttributes.Offline)!=0)return null;
                SHCreateItemFromParsingName(path,Ptr.Zero,ref iid,out p);
                factory=(IImageFactory)Marshal.GetObjectForIUnknown(p);
                factory.GetImage(new Size(size,size),0,out bmp);
                using(var img=Image.FromHbitmap(bmp))
                using(var stream=new MemoryStream()){
                    img.Save(stream,ImageFormat.Png);
                    return "data:image/png;base64,"+Convert.ToBase64String(stream.ToArray());
                }
            }catch{return null;}
            finally {if(bmp!=Ptr.Zero)DeleteObject(bmp);if(factory!=null)Marshal.ReleaseComObject(factory);if(p!=Ptr.Zero)Marshal.Release(p);}
        }
    }
}
