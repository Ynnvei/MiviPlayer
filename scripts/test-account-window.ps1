$ErrorActionPreference = 'Stop'
$taskProject = Split-Path -Parent $PSScriptRoot
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class MiviNativeWindowFixture {
  public delegate IntPtr WindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct WndClass {
    public uint style; public WindowProc proc; public int clsExtra, wndExtra; public IntPtr instance, icon, cursor, background;
    public string menu, name;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern ushort RegisterClass(ref WndClass wc);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateWindowEx(uint ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr data);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int command);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  public static WindowProc callback = DefWindowProc;
  public static IntPtr Create(string cls, bool input, IntPtr owner) {
    var instance = GetModuleHandle(null);
    var wc = new WndClass { proc=callback, instance=instance, name=cls };
    RegisterClass(ref wc);
    var h = CreateWindowEx(0,cls,"Mivi account window regression",input ? 0x88000000u : 0x00CF0000u,-24000,-24000,1100,820,owner,IntPtr.Zero,instance,IntPtr.Zero);
    if(h==IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    return h;
  }
}
'@
$taskWindows = [System.Collections.Generic.List[IntPtr]]::new()
function Assert-WindowCondition([bool]$condition,[string]$detail) { if (-not $condition) { throw $detail } }
function Invoke-AccountWindow([string]$action) {
  $taskOutput = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $taskProject 'electron/client/window.ps1') -OwnerPid $PID -Action $action
  if ($LASTEXITCODE -ne 0) { throw "Window helper failed: $taskOutput" }
  return ($taskOutput | ConvertFrom-Json)
}
try {
  $taskBrowser = [MiviNativeWindowFixture]::Create('Chrome_WidgetWin_1',$false,[IntPtr]::Zero)
  $taskWindows.Add($taskBrowser)
  $taskIme = [MiviNativeWindowFixture]::Create('IME',$true,$taskBrowser)
  $taskWindows.Add($taskIme)
  $taskInputUi = [MiviNativeWindowFixture]::Create('MSCTFIME UI',$true,$taskIme)
  $taskWindows.Add($taskInputUi)
  $taskOther = [MiviNativeWindowFixture]::Create('MiviUnrelatedWindowFixture',$false,[IntPtr]::Zero)
  $taskWindows.Add($taskOther)
  $taskShown = Invoke-AccountWindow 'show'
  Assert-WindowCondition ($taskShown.found -and $taskShown.visible -and $taskShown.enabled -and $taskShown.browserWindows -eq 1) 'The actual browser must be shown and enabled'
  Assert-WindowCondition (-not [MiviNativeWindowFixture]::IsWindowVisible($taskIme)) 'A hidden IME window was incorrectly restored'
  Assert-WindowCondition (-not [MiviNativeWindowFixture]::IsWindowVisible($taskInputUi)) 'A hidden input-method UI window was incorrectly restored'
  Assert-WindowCondition (-not [MiviNativeWindowFixture]::IsWindowVisible($taskOther)) 'An unrelated titled window was incorrectly restored'
  [void][MiviNativeWindowFixture]::ShowWindow($taskIme,5)
  [void][MiviNativeWindowFixture]::ShowWindow($taskInputUi,5)
  $taskRepaired = Invoke-AccountWindow 'show'
  Assert-WindowCondition ($taskRepaired.repairedInputWindows -eq 2) 'Both overlays created by an older release must be repaired'
  Assert-WindowCondition (-not [MiviNativeWindowFixture]::IsWindowVisible($taskIme) -and -not [MiviNativeWindowFixture]::IsWindowVisible($taskInputUi)) 'Disabled input windows still cover the browser'
  $taskHidden = Invoke-AccountWindow 'hide'
  Assert-WindowCondition ($taskHidden.found -and -not $taskHidden.visible -and -not [MiviNativeWindowFixture]::IsWindowVisible($taskBrowser)) 'The browser must hide after authentication'
  $taskReport = [pscustomobject]@{result='PASS';checkedAt=[DateTime]::UtcNow.ToString('o');browserOnlyShown=$true;inputHelpersRemainHidden=$true;unrelatedWindowUnchanged=$true;oldInputOverlaysRepaired=2;browserRemainsEnabled=$true;browserHidesAfterAuthentication=$true}
  $taskJson = $taskReport | ConvertTo-Json -Depth 4
  $taskJson | Set-Content -LiteralPath (Join-Path $taskProject 'docs/verification/account-window-native.json') -Encoding UTF8
  $taskJson
} finally { foreach ($taskWindow in $taskWindows) { [void][MiviNativeWindowFixture]::DestroyWindow($taskWindow) } }
