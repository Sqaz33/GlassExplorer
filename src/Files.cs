using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using F = System.Environment.SpecialFolder;

namespace Glass {
    sealed class Entry {
        public string path, name, icon, kind;
        public long size, free, time;
        public bool dir, drive, system, disabled;
        public static Entry From(FileSystemInfo f) {
            var d=f is DirectoryInfo;
            return new Entry {path=f.FullName,name=f.Name,dir=d,kind=d?"Папка":f.Extension.Trim('.').ToUpperInvariant(),
                time=(f.LastWriteTimeUtc.Ticks-621355968000000000L)/10000,
                size=d?0:((FileInfo)f).Length,icon=d?"folder":"file"};
        }
        public static Entry Lookup(string path) {
            try {
                if(Directory.Exists(path))return From(new DirectoryInfo(path));
                if(File.Exists(path))return From(new FileInfo(path));
            }catch{}
            return null;
        }
    }

    static class Files {
        [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
        static extern int SHGetKnownFolderPath(ref Guid id,uint flags,IntPtr token,out IntPtr path);

        static string Downloads() {
            var id=new Guid("374DE290-123F-4565-9164-39C4925E467B");
            IntPtr ptr;
            if(SHGetKnownFolderPath(ref id,0,IntPtr.Zero,out ptr)!=0)
                return Path.Combine(Environment.GetFolderPath(F.UserProfile),"Downloads");
            try{return Marshal.PtrToStringUni(ptr);}finally{Marshal.FreeCoTaskMem(ptr);}
        }

        public static Entry[] Folders(){
            var paths=new []{ Environment.GetFolderPath(F.DesktopDirectory),Downloads(),Environment.GetFolderPath(F.MyDocuments),
                Environment.GetFolderPath(F.MyPictures),Environment.GetFolderPath(F.MyMusic),Environment.GetFolderPath(F.MyVideos) };
            var names=new []{"Рабочий стол","Загрузки","Документы","Изображения","Музыка","Видео"};
            var icons=new []{"monitor","download","file-text","image","music","film"};
            return paths.Select((p,i)=>new Entry {path=p,name=names[i],icon=icons[i],dir=true,disabled=String.IsNullOrEmpty(p)}).ToArray();
        }

        public static Entry[] Drives(){
            var result=new List<Entry>();
            foreach(var d in DriveInfo.GetDrives()){
                if(d.DriveType==DriveType.NoRootDirectory)continue;
                var e=new Entry {dir=true,drive=true,system=d.Name.Equals(Path.GetPathRoot(Environment.SystemDirectory),StringComparison.OrdinalIgnoreCase),
                    path=d.Name,kind=d.DriveType.ToString(),icon="hard-drive"};
                string label=e.system?"Система":d.DriveType==DriveType.Network?"Сеть":d.DriveType==DriveType.Removable?"USB":"Диск";
                try{
                    if(d.IsReady) {
                        e.size=d.TotalSize;e.free=d.AvailableFreeSpace;
                        if(d.VolumeLabel.Length>0)label=d.VolumeLabel;
                        e.kind=d.DriveFormat;
                    } else e.disabled=true;
                }catch{e.disabled=true;}
                e.name=label+" ("+d.Name.Substring(0,2)+")";
                result.Add(e);
            }
            return result.ToArray();
        }
        // Never follow directory junctions during a recursive search.
        public static object List(string location,string term,bool hidden,CancellationToken cancel) {
            var dir=new DirectoryInfo(Shell.Full(location));
            var hits=new List<Entry>();
            var queue=new Queue<DirectoryInfo>();
            queue.Enqueue(dir);
            int skipped=0;
            bool searching=!String.IsNullOrWhiteSpace(term),more=false;
            var watch=System.Diagnostics.Stopwatch.StartNew();
            while(queue.Count>0 && !more) {
                cancel.ThrowIfCancellationRequested();
                var current=queue.Dequeue();
                try {
                    foreach(var f in current.EnumerateFileSystemInfos()) {
                        cancel.ThrowIfCancellationRequested();
                        if(searching && (hits.Count>=3000 || watch.ElapsedMilliseconds>15000)){more=true;break;}
                        try{
                            var attr=f.Attributes;
                            if(!hidden && (attr&(FileAttributes.System|FileAttributes.Hidden))!=0)continue;
                            if(searching && f is DirectoryInfo && (attr&FileAttributes.ReparsePoint)==0)queue.Enqueue((DirectoryInfo)f);
                            if(!searching || f.Name.IndexOf(term,StringComparison.CurrentCultureIgnoreCase)>=0)hits.Add(Entry.From(f));
                        }catch(IOException){skipped++;}catch(UnauthorizedAccessException){skipped++;}
                    }
                }catch(UnauthorizedAccessException){if(current==dir)throw;skipped++;}
                 catch(IOException){if(current==dir)throw;skipped++;}
            }
            return new {path=dir.FullName,parent=dir.Parent==null?"":dir.Parent.FullName,items=hits,skipped,more};
        }
        public static string Wallpaper(){
            string file=Path.Combine(Environment.GetFolderPath(F.ApplicationData),@"Microsoft\Windows\Themes\TranscodedWallpaper");
            if(!File.Exists(file))throw new FileNotFoundException("Не найдена копия обоев Windows.");
            return "data:image/jpeg;base64,"+Convert.ToBase64String(File.ReadAllBytes(file));
        }
    }
}
