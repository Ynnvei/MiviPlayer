param([int]$OwnerPid, [ValidateSet('show','hide')][string]$Action)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class MiviClientWindow {
  public delegate bool WindowVisitor(IntPtr handle, IntPtr extra);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(WindowVisitor visitor, IntPtr extra);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint process);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr handle, int command);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr handle);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr handle, StringBuilder name, int count);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr handle, IntPtr after, int x, int y, int width, int height, uint flags);
}
'@
$taskClientProcess = $OwnerPid
$taskBrowserWindows = [System.Collections.Generic.List[IntPtr]]::new()
$taskInputWindows = [System.Collections.Generic.List[IntPtr]]::new()
$taskVisitor = [MiviClientWindow+WindowVisitor] {
  param([IntPtr]$handle, [IntPtr]$extra)
  [uint32]$taskWindowProcess = 0
  [void][MiviClientWindow]::GetWindowThreadProcessId($handle, [ref]$taskWindowProcess)
  if ($taskWindowProcess -eq $taskClientProcess) {
    $taskClass = [System.Text.StringBuilder]::new(256)
    [void][MiviClientWindow]::GetClassName($handle, $taskClass, 256)
    if ($taskClass.ToString() -eq 'Chrome_WidgetWin_1' -and [MiviClientWindow]::GetWindowTextLength($handle) -gt 0) {
      $taskBrowserWindows.Add($handle)
    } elseif ($taskClass.ToString() -in @('IME','MSCTFIME UI') -and [MiviClientWindow]::IsWindowVisible($handle)) {
      $taskInputWindows.Add($handle)
    }
  }
  return $true
}
[void][MiviClientWindow]::EnumWindows($taskVisitor, [IntPtr]::Zero)
# Older releases mistakenly restored these disabled system windows over the web page.
# Hide only this browser process's input-method helpers; never move or activate them.
foreach ($taskInputWindow in $taskInputWindows) { [void][MiviClientWindow]::ShowWindowAsync($taskInputWindow, 0) }
$taskFocusWindow = [IntPtr]::Zero
foreach ($taskBrowserWindow in $taskBrowserWindows) {
  if ($Action -eq 'show') {
    [void][MiviClientWindow]::SetWindowPos($taskBrowserWindow, [IntPtr]::Zero, 120, 80, 1100, 820, 0x0014)
    [void][MiviClientWindow]::ShowWindowAsync($taskBrowserWindow, 9)
    if ($taskFocusWindow -eq [IntPtr]::Zero -and [MiviClientWindow]::IsWindowEnabled($taskBrowserWindow)) { $taskFocusWindow = $taskBrowserWindow }
  } else { [void][MiviClientWindow]::ShowWindowAsync($taskBrowserWindow, 0) }
}
Start-Sleep -Milliseconds 120
if ($taskFocusWindow -ne [IntPtr]::Zero) { [void][MiviClientWindow]::SetForegroundWindow($taskFocusWindow) }
$taskVisible = $false
$taskEnabled = $false
foreach ($taskBrowserWindow in $taskBrowserWindows) {
  if ([MiviClientWindow]::IsWindowVisible($taskBrowserWindow)) {
    $taskVisible = $true
    $taskEnabled = $taskEnabled -or [MiviClientWindow]::IsWindowEnabled($taskBrowserWindow)
  }
}
[pscustomobject]@{found=($taskBrowserWindows.Count -gt 0);visible=$taskVisible;enabled=$taskEnabled;browserWindows=$taskBrowserWindows.Count;repairedInputWindows=$taskInputWindows.Count;foreground=($taskFocusWindow -ne [IntPtr]::Zero -and [MiviClientWindow]::GetForegroundWindow() -eq $taskFocusWindow)} | ConvertTo-Json -Compress
