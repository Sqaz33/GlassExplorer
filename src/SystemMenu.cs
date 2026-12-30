using System;
using System.Runtime.InteropServices;
using Ptr=System.IntPtr;
namespace Glass {
    internal static partial class Shell {
        [ComImport,Guid("000214E6-0000-0000-C000-000000000046"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellFolder {
            void ParseDisplayName(); void EnumObjects(); void BindToObject(); void BindToStorage();
            void CompareIDs(); void CreateViewObject(); void GetAttributesOf();
            void GetUIObjectOf(Ptr owner,uint count,ref Ptr items,ref Guid iid,Ptr reserved,[MarshalAs(UnmanagedType.Interface)] out IContextMenu menu);
        }
        [ComImport,Guid("000214E4-0000-0000-C000-000000000046"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IContextMenu {
            [PreserveSig]int QueryContextMenu(Ptr menu,uint index,uint first,uint last,uint flags);
            void InvokeCommand(ref Invoke info);
            void GetCommandString();
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Invoke {
            public int size,flags;public Ptr owner,verb,parameters,directory;
            public int show,hotkey;public Ptr icon;
        }
        [DllImport("shell32.dll",CharSet=CharSet.Unicode,PreserveSig=false)]static extern void SHParseDisplayName(string name,Ptr context,out Ptr pidl,uint attr,Ptr result);
        [DllImport("shell32.dll",PreserveSig=false)]static extern void SHBindToParent(Ptr pidl,ref Guid id,out IShellFolder folder,out Ptr child);
        [DllImport("user32.dll")]static extern Ptr CreatePopupMenu();
        [DllImport("user32.dll")]static extern bool DestroyMenu(Ptr menu);
        [DllImport("user32.dll")]static extern int TrackPopupMenuEx(Ptr menu,uint flags,int x,int y,Ptr owner,Ptr info);
        [DllImport("user32.dll")]static extern bool GetCursorPos(out System.Drawing.Point p);

        public static void Menu(string path,Ptr hwnd) {
            Ptr pidl,child,hm=Ptr.Zero;
            IShellFolder folder=null;IContextMenu menu=null;
            SHParseDisplayName(Full(path),Ptr.Zero,out pidl,0,Ptr.Zero);
            try {
                Guid iid=typeof(IShellFolder).GUID;
                SHBindToParent(pidl,ref iid,out folder,out child);
                iid=typeof(IContextMenu).GUID;
                folder.GetUIObjectOf(hwnd,1,ref child,ref iid,Ptr.Zero,out menu);
                hm=CreatePopupMenu();
                Marshal.ThrowExceptionForHR(menu.QueryContextMenu(hm,0,1,0x7fff,0));
                System.Drawing.Point p;GetCursorPos(out p);
                int command=TrackPopupMenuEx(hm,0x102,p.X,p.Y,hwnd,Ptr.Zero);
                if(command>0) {
                    var info=new Invoke { size=Marshal.SizeOf(typeof(Invoke)),owner=hwnd,verb=(Ptr)(command-1),show=1 };
                    menu.InvokeCommand(ref info);
                }
            } finally {
                if(hm!=Ptr.Zero)DestroyMenu(hm);
                if(menu!=null)Marshal.ReleaseComObject(menu);
                if(folder!=null)Marshal.ReleaseComObject(folder);
                Marshal.FreeCoTaskMem(pidl);
            }
        }
    }
}
