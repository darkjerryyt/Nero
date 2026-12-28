/*
 * NeroViGEmBridge – kleiner Helfer für NeroControl.
 *
 * Spricht direkt mit dem ViGEmBus-Treiber (BSD-3-Clause, Nefarius Software
 * Solutions) über die von ViGEmClient (MIT) dokumentierten IOCTLs. Erstellt
 * einen virtuellen Xbox-360-Controller (XInput) und aktualisiert dessen
 * Eingabebericht. Kein Kernel-Treiber, keine Installation, keine Adminrechte.
 *
 * Protokoll (stdin/stdout, eine JSON-Zeile pro Befehl/Ereignis):
 *   {"cmd":"create"}                       -> {"event":"created","ok":true,"userIndex":0}
 *   {"cmd":"update","buttons":4096,"lt":0,"rt":0,"lx":0,"ly":0,"rx":0,"ry":0}
 *   {"cmd":"ping"}                         -> {"event":"pong"}
 *   {"cmd":"stop"}                         -> Controller abstecken, Prozess endet
 *   stdin EOF oder 4 s ohne Befehl         -> Controller abstecken, Prozess endet
 */
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;

static class NeroViGEmBridge
{
    const uint GENERIC_READ = 0x80000000;
    const uint GENERIC_WRITE = 0x40000000;
    const uint FILE_SHARE_READ = 0x00000001;
    const uint FILE_SHARE_WRITE = 0x00000002;
    const uint OPEN_EXISTING = 3;
    const uint FILE_ATTRIBUTE_NORMAL = 0x00000080;
    const uint FILE_FLAG_NO_BUFFERING = 0x20000000;
    const uint FILE_FLAG_OVERLAPPED = 0x40000000;
    const uint FILE_FLAG_WRITE_THROUGH = 0x80000000;
    const uint DIGCF_PRESENT = 0x02;
    const uint DIGCF_DEVICEINTERFACE = 0x10;
    const uint ERROR_IO_PENDING = 997;
    const uint VIGEM_COMMON_VERSION = 0x0001;
    const uint IOCTL_VIGEM_BASE = 0x801;
    const uint FILE_DEVICE_BUS_EXTENDER = 0x002A;

    static uint CtlCode(uint device, uint function, uint method, uint access)
    {
        return (device << 16) | (access << 14) | (function << 2) | method;
    }
    static uint BusenumW(uint index) { return CtlCode(FILE_DEVICE_BUS_EXTENDER, index, 0, 2); }
    static uint BusenumRW(uint index) { return CtlCode(FILE_DEVICE_BUS_EXTENDER, index, 0, 3); }

    static readonly uint IOCTL_PLUGIN_TARGET = BusenumW(IOCTL_VIGEM_BASE + 0x000);
    static readonly uint IOCTL_UNPLUG_TARGET = BusenumW(IOCTL_VIGEM_BASE + 0x001);
    static readonly uint IOCTL_CHECK_VERSION = BusenumW(IOCTL_VIGEM_BASE + 0x002);
    static readonly uint IOCTL_WAIT_DEVICE_READY = BusenumW(IOCTL_VIGEM_BASE + 0x003);
    static readonly uint IOCTL_XUSB_SUBMIT_REPORT = BusenumW(IOCTL_VIGEM_BASE + 0x201);
    static readonly uint IOCTL_XUSB_GET_USER_INDEX = BusenumRW(IOCTL_VIGEM_BASE + 0x206);

    static readonly Guid GUID_DEVINTERFACE_BUSENUM_VIGEM = new Guid("96E42B22-F5E9-42F8-B043-ED0F932F014F");

    [StructLayout(LayoutKind.Sequential)]
    struct SP_DEVICE_INTERFACE_DATA
    {
        public uint cbSize;
        public Guid InterfaceClassGuid;
        public uint Flags;
        public IntPtr Reserved;
    }

    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr SetupDiGetClassDevs(ref Guid ClassGuid, IntPtr Enumerator, IntPtr hwndParent, uint Flags);
    [DllImport("setupapi.dll", SetLastError = true)]
    static extern bool SetupDiEnumDeviceInterfaces(IntPtr DeviceInfoSet, IntPtr DeviceInfoData, ref Guid InterfaceClassGuid, uint MemberIndex, ref SP_DEVICE_INTERFACE_DATA DeviceInterfaceData);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr DeviceInfoSet, ref SP_DEVICE_INTERFACE_DATA DeviceInterfaceData, IntPtr DeviceInterfaceDetailData, uint DeviceInterfaceDetailDataSize, out uint RequiredSize, IntPtr DeviceInfoData);
    [DllImport("setupapi.dll", SetLastError = true)]
    static extern bool SetupDiDestroyDeviceInfoList(IntPtr DeviceInfoSet);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFile(string lpFileName, uint dwDesiredAccess, uint dwShareMode, IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(SafeFileHandle hDevice, uint dwIoControlCode, byte[] lpInBuffer, int nInBufferSize, byte[] lpOutBuffer, int nOutBufferSize, out uint lpBytesReturned, IntPtr lpOverlapped);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr CreateEvent(IntPtr lpEventAttributes, bool bManualReset, bool bInitialState, IntPtr lpName);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetOverlappedResult(SafeFileHandle hFile, IntPtr lpOverlapped, out uint lpNumberOfBytesTransferred, bool bWait);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CancelIoEx(SafeFileHandle hFile, IntPtr lpOverlapped);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr hObject);

    static SafeFileHandle bus = null;
    static uint serial = 1;
    static volatile bool created = false;
    static long lastCommandTicks = 0;
    static volatile bool stopping = false;
    static readonly object ioLock = new object();

    static void Emit(string json)
    {
        Console.Out.WriteLine(json);
        Console.Out.Flush();
    }

    static string Esc(string s)
    {
        return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ");
    }

    static void Fail(string stage, int err, string message)
    {
        Emit("{\"event\":\"error\",\"stage\":\"" + Esc(stage) + "\",\"code\":" + err + ",\"message\":\"" + Esc(message) + "\"}");
    }

    static bool Ioctl(uint code, byte[] inBuf, out byte[] outBuf, int outSize, int timeoutMs, out int err)
    {
        outBuf = outSize > 0 ? new byte[outSize] : null;
        err = 0;
        IntPtr ev = CreateEvent(IntPtr.Zero, true, false, IntPtr.Zero);
        if (ev == IntPtr.Zero)
        {
            err = Marshal.GetLastWin32Error();
            return false;
        }
        NativeOverlapped ov = new NativeOverlapped();
        ov.EventHandle = ev;
        int size = Marshal.SizeOf(typeof(NativeOverlapped));
        IntPtr ovPtr = Marshal.AllocHGlobal(size);
        try
        {
            Marshal.StructureToPtr(ov, ovPtr, false);
            uint transferred = 0;
            bool ok = DeviceIoControl(bus, code, inBuf, inBuf == null ? 0 : inBuf.Length, outBuf, outSize, out transferred, ovPtr);
            if (!ok)
            {
                err = Marshal.GetLastWin32Error();
                if (err == ERROR_IO_PENDING)
                {
                    uint wait = WaitForSingleObject(ev, (uint)Math.Max(1, timeoutMs));
                    if (wait == 0)
                    {
                        ok = GetOverlappedResult(bus, ovPtr, out transferred, false);
                        if (!ok) err = Marshal.GetLastWin32Error();
                        else err = 0;
                    }
                    else
                    {
                        // Timeout: ausstehende E/A zuerst abbrechen und abschließen, bevor
                        // Overlapped-Struktur und Event freigegeben werden (sonst Zugriff
                        // des Kernels auf freigegebenen Speicher).
                        CancelIoEx(bus, ovPtr);
                        GetOverlappedResult(bus, ovPtr, out transferred, true);
                        err = 1460; // WAIT_TIMEOUT
                        ok = false;
                    }
                }
            }
            else
            {
                err = 0;
            }
            return ok;
        }
        finally
        {
            Marshal.FreeHGlobal(ovPtr);
            CloseHandle(ev);
        }
    }

    static bool OpenBus()
    {
        Guid busGuid = GUID_DEVINTERFACE_BUSENUM_VIGEM;
        IntPtr set = SetupDiGetClassDevs(ref busGuid, IntPtr.Zero, IntPtr.Zero, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
        if (set == IntPtr.Zero || set == new IntPtr(-1))
        {
            Fail("open", Marshal.GetLastWin32Error(), "SetupDiGetClassDevs fehlgeschlagen – ViGEmBus nicht gefunden.");
            return false;
        }
        try
        {
            Guid guid = GUID_DEVINTERFACE_BUSENUM_VIGEM;
            for (uint i = 0; ; i++)
            {
                SP_DEVICE_INTERFACE_DATA data = new SP_DEVICE_INTERFACE_DATA();
                data.cbSize = (uint)Marshal.SizeOf(typeof(SP_DEVICE_INTERFACE_DATA));
                if (!SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref guid, i, ref data))
                {
                    if (i == 0) Fail("open", Marshal.GetLastWin32Error(), "Kein ViGEmBus-Gerät gefunden.");
                    break;
                }
                uint required = 0;
                SetupDiGetDeviceInterfaceDetail(set, ref data, IntPtr.Zero, 0, out required, IntPtr.Zero);
                if (required == 0) continue;
                IntPtr detail = Marshal.AllocHGlobal((int)required);
                try
                {
                    for (int z = 0; z < (int)required; z++) Marshal.WriteByte(detail, z, 0);
                    Marshal.WriteInt32(detail, IntPtr.Size == 8 ? 8 : 6);
                    uint req2 = 0;
                    if (!SetupDiGetDeviceInterfaceDetail(set, ref data, detail, required, out req2, IntPtr.Zero)) continue;
                    string path = Marshal.PtrToStringUni(IntPtr.Add(detail, 4));
                    SafeFileHandle h = CreateFile(path, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING,
                        FILE_ATTRIBUTE_NORMAL | FILE_FLAG_NO_BUFFERING | FILE_FLAG_WRITE_THROUGH | FILE_FLAG_OVERLAPPED, IntPtr.Zero);
                    if (h.IsInvalid)
                    {
                        Fail("open", Marshal.GetLastWin32Error(), "ViGEmBus-Gerät konnte nicht geöffnet werden.");
                        continue;
                    }
                    bus = h;
                    byte[] ver = new byte[8];
                    BitConverter.GetBytes((uint)8).CopyTo(ver, 0);
                    BitConverter.GetBytes(VIGEM_COMMON_VERSION).CopyTo(ver, 4);
                    byte[] dummy;
                    int err;
                    if (!Ioctl(IOCTL_CHECK_VERSION, ver, out dummy, 0, 4000, out err))
                    {
                        Fail("version", err, "ViGEmBus-Versionsprüfung fehlgeschlagen (Treiber zu alt oder inkompatibel).");
                        bus.Close();
                        bus = null;
                        continue;
                    }
                    return true;
                }
                finally
                {
                    Marshal.FreeHGlobal(detail);
                }
            }
        }
        finally
        {
            SetupDiDestroyDeviceInfoList(set);
        }
        return false;
    }

    static bool CreateTarget(out uint userIndex, out string error)
    {
        userIndex = 0;
        error = null;
        byte[] plugin = new byte[16];
        BitConverter.GetBytes((uint)16).CopyTo(plugin, 0);
        BitConverter.GetBytes(serial).CopyTo(plugin, 4);
        BitConverter.GetBytes((int)0).CopyTo(plugin, 8); // Xbox360Wired
        byte[] dummy;
        int err;
        if (!Ioctl(IOCTL_PLUGIN_TARGET, plugin, out dummy, 0, 5000, out err))
        {
            error = "PlugIn fehlgeschlagen (Code " + err + ").";
            return false;
        }
        byte[] ready = new byte[8];
        BitConverter.GetBytes((uint)8).CopyTo(ready, 0);
        BitConverter.GetBytes(serial).CopyTo(ready, 4);
        if (!Ioctl(IOCTL_WAIT_DEVICE_READY, ready, out dummy, 0, 10000, out err))
        {
            error = "Gerät wurde nicht bereit (Code " + err + ").";
            UnplugSerial();
            return false;
        }
        byte[] idxIn = new byte[12];
        BitConverter.GetBytes((uint)12).CopyTo(idxIn, 0);
        BitConverter.GetBytes(serial).CopyTo(idxIn, 4);
        byte[] idxOut;
        if (!Ioctl(IOCTL_XUSB_GET_USER_INDEX, idxIn, out idxOut, 12, 4000, out err) || idxOut == null || idxOut.Length < 12)
        {
            error = "XInput-Slot konnte nicht ermittelt werden (Code " + err + ").";
            UnplugSerial();
            return false;
        }
        userIndex = BitConverter.ToUInt32(idxOut, 8);
        created = true;
        Interlocked.Exchange(ref lastCommandTicks, DateTime.UtcNow.Ticks);
        return true;
    }

    static void UnplugSerial()
    {
        if (bus == null) return;
        byte[] unplug = new byte[8];
        BitConverter.GetBytes((uint)8).CopyTo(unplug, 0);
        BitConverter.GetBytes(serial).CopyTo(unplug, 4);
        byte[] dummy;
        int err;
        Ioctl(IOCTL_UNPLUG_TARGET, unplug, out dummy, 0, 2000, out err);
    }

    static void Unplug()
    {
        if (bus == null || !created) return;
        UnplugSerial();
        created = false;
    }

    static bool SendReport(uint buttons, int lt, int rt, int lx, int ly, int rx, int ry, out string error)
    {
        error = null;
        if (bus == null || !created)
        {
            error = "Kein virtueller Controller aktiv.";
            return false;
        }
        byte[] buf = new byte[20];
        BitConverter.GetBytes((uint)20).CopyTo(buf, 0);
        BitConverter.GetBytes(serial).CopyTo(buf, 4);
        BitConverter.GetBytes((ushort)(buttons & 0xFFFF)).CopyTo(buf, 8);
        buf[10] = (byte)Clamp(lt, 0, 255);
        buf[11] = (byte)Clamp(rt, 0, 255);
        BitConverter.GetBytes((short)Clamp(lx, -32768, 32767)).CopyTo(buf, 12);
        BitConverter.GetBytes((short)Clamp(ly, -32768, 32767)).CopyTo(buf, 14);
        BitConverter.GetBytes((short)Clamp(rx, -32768, 32767)).CopyTo(buf, 16);
        BitConverter.GetBytes((short)Clamp(ry, -32768, 32767)).CopyTo(buf, 18);
        byte[] dummy;
        int err;
        if (!Ioctl(IOCTL_XUSB_SUBMIT_REPORT, buf, out dummy, 0, 1500, out err))
        {
            error = "Bericht konnte nicht gesendet werden (Code " + err + ").";
            return false;
        }
        Interlocked.Exchange(ref lastCommandTicks, DateTime.UtcNow.Ticks);
        return true;
    }

    static int Clamp(int v, int min, int max) { return v < min ? min : (v > max ? max : v); }

    static int ReadInt(string line, string key, int fallback)
    {
        Match m = Regex.Match(line, "\"" + key + "\"\\s*:\\s*(-?\\d+)");
        if (!m.Success) return fallback;
        int value;
        return int.TryParse(m.Groups[1].Value, out value) ? value : fallback;
    }

    static string ReadString(string line, string key)
    {
        Match m = Regex.Match(line, "\"" + key + "\"\\s*:\\s*\"([^\"]*)\"");
        return m.Success ? m.Groups[1].Value : "";
    }

    static int Main()
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        if (!OpenBus())
        {
            Emit("{\"event\":\"ready\",\"ok\":false}");
            return 2;
        }
        Emit("{\"event\":\"ready\",\"ok\":true}");

        Thread watchdog = new Thread(delegate ()
        {
            while (!stopping)
            {
                Thread.Sleep(250);
                if (!created) continue;
                long last = Interlocked.Read(ref lastCommandTicks);
                if (last > 0 && (DateTime.UtcNow.Ticks - last) > TimeSpan.FromSeconds(4).Ticks)
                {
                    lock (ioLock) { Unplug(); }
                    Emit("{\"event\":\"watchdog\",\"unplugged\":true}");
                    stopping = true;
                    Environment.Exit(0);
                }
            }
        });
        watchdog.IsBackground = true;
        watchdog.Start();

        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            line = line.Trim();
            if (line.Length == 0) continue;
            string cmd = ReadString(line, "cmd");
            if (cmd == "ping")
            {
                Interlocked.Exchange(ref lastCommandTicks, DateTime.UtcNow.Ticks);
                Emit("{\"event\":\"pong\"}");
                continue;
            }
            if (cmd == "create")
            {
                lock (ioLock)
                {
                    uint userIndex;
                    string error;
                    if (!CreateTarget(out userIndex, out error))
                    {
                        Emit("{\"event\":\"created\",\"ok\":false,\"error\":\"" + Esc(error) + "\"}");
                    }
                    else
                    {
                        Emit("{\"event\":\"created\",\"ok\":true,\"serial\":" + serial + ",\"userIndex\":" + userIndex + "}");
                    }
                }
                continue;
            }
            if (cmd == "update")
            {
                uint buttons = (uint)Math.Max(0, ReadInt(line, "buttons", 0));
                int lt = ReadInt(line, "lt", 0);
                int rt = ReadInt(line, "rt", 0);
                int lx = ReadInt(line, "lx", 0);
                int ly = ReadInt(line, "ly", 0);
                int rx = ReadInt(line, "rx", 0);
                int ry = ReadInt(line, "ry", 0);
                lock (ioLock)
                {
                    string error;
                    if (!SendReport(buttons, lt, rt, lx, ly, rx, ry, out error))
                    {
                        Emit("{\"event\":\"error\",\"stage\":\"update\",\"message\":\"" + Esc(error) + "\"}");
                    }
                }
                continue;
            }
            if (cmd == "stop" || cmd == "exit")
            {
                break;
            }
        }
        stopping = true;
        lock (ioLock) { Unplug(); }
        try { if (bus != null) bus.Close(); } catch { }
        return 0;
    }
}
