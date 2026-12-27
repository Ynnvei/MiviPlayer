const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const net = require('node:net');
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}
async function profileProcess(profile) {
  const script = '$ErrorActionPreference="Stop"; $taskProfile=$env:MIVI_ENGINE_PROFILE; Get-CimInstance Win32_Process -Filter "Name=\'msedge.exe\'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($taskProfile) -and $_.CommandLine -notmatch "--type=" } | ForEach-Object { $taskPort=[regex]::Match($_.CommandLine,"--remote-debugging-port=(\\d+)").Groups[1].Value; if ($taskPort) { [pscustomobject]@{pid=$_.ProcessId;port=[int]$taskPort;karaokeCapture=$_.CommandLine.Contains("--auto-accept-this-tab-capture")} | ConvertTo-Json -Compress } }';
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 12000, env: { ...process.env, MIVI_ENGINE_PROFILE: path.resolve(profile) }, encoding: 'utf8' }, (error, stdout) => {
    if (error) return resolve(null);
    try { resolve(JSON.parse(stdout.trim().split(/\r?\n/)[0])); } catch { resolve(null); }
  }));
}
async function endpoint(port, fetcher = fetch) {
  try { const result = await fetcher(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1200) }); const data = await result.json(); return result.ok && typeof data.webSocketDebuggerUrl === 'string' ? data.webSocketDebuggerUrl : null; } catch { return null; }
}
function remember(profile, port, pid) { fs.writeFileSync(path.join(profile, 'mivi-engine.json'), JSON.stringify({ port, pid, profile: path.resolve(profile) })); }
function remembered(profile) {
  try { const data = JSON.parse(fs.readFileSync(path.join(profile, 'mivi-engine.json'), 'utf8')); return data.profile === path.resolve(profile) && Number.isInteger(data.port) && data.port > 0 && data.port <= 65535 ? data : null; } catch { return null; }
}
async function stopProfile(profile, expectedPid) {
  const script = '$ErrorActionPreference="Stop"; $taskProfile=$env:MIVI_ENGINE_PROFILE; $taskExpected=[int]$env:MIVI_ENGINE_PID; $taskProcesses=@(Get-CimInstance Win32_Process -Filter "Name=\'msedge.exe\'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($taskProfile) }); if (-not ($taskProcesses | Where-Object { $_.ProcessId -eq $taskExpected -and $_.CommandLine -notmatch "--type=" })) { throw "Profile owner changed" }; $taskProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }';
  return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 12000, env: { ...process.env, MIVI_ENGINE_PROFILE: path.resolve(profile), MIVI_ENGINE_PID: String(expectedPid) } }, error => error ? reject(new Error('engine-unresponsive')) : resolve()));
}
module.exports = { freePort, profileProcess, endpoint, remember, remembered, stopProfile };
