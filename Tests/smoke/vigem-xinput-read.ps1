param([int]$Slot = 0)
# Liest den XInput-Zustand eines Slots (0-3) und gibt JSON aus.
$src = @"
using System;
using System.Runtime.InteropServices;
public static class NeroXInput {
  [StructLayout(LayoutKind.Sequential)]
  public struct XINPUT_GAMEPAD {
    public ushort wButtons;
    public byte bLeftTrigger;
    public byte bRightTrigger;
    public short sThumbLX;
    public short sThumbLY;
    public short sThumbRX;
    public short sThumbRY;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct XINPUT_STATE {
    public uint dwPacketNumber;
    public XINPUT_GAMEPAD Gamepad;
  }
  [DllImport("xinput1_4.dll", EntryPoint = "XInputGetState")]
  public static extern uint XInputGetState(uint dwUserIndex, out XINPUT_STATE pState);
  public static string Read(uint slot) {
    XINPUT_STATE st;
    uint res = XInputGetState(slot, out st);
    if (res != 0) return "{\"connected\":false,\"error\":" + res + "}";
    return "{\"connected\":true,\"packet\":" + st.dwPacketNumber +
      ",\"buttons\":" + st.Gamepad.wButtons +
      ",\"lt\":" + st.Gamepad.bLeftTrigger +
      ",\"rt\":" + st.Gamepad.bRightTrigger +
      ",\"lx\":" + st.Gamepad.sThumbLX +
      ",\"ly\":" + st.Gamepad.sThumbLY +
      ",\"rx\":" + st.Gamepad.sThumbRX +
      ",\"ry\":" + st.Gamepad.sThumbRY + "}";
  }
}
"@
Add-Type -TypeDefinition $src -Language CSharp
[NeroXInput]::Read([uint32]$Slot)
