const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')

module.exports = function updateLauncher(artifact) {
  const root = path.resolve(__dirname, '..')
  const filename = path.basename(artifact)
  if (filename !== artifact || !filename.endsWith('.exe') || !fs.existsSync(path.join(root, 'release', filename))) throw new Error('The release must exist before updating its shortcut')
  const manifest = path.join(root, 'release', 'current-release.txt')
  fs.writeFileSync(manifest + '.tmp', filename + '\r\n', 'ascii')
  fs.renameSync(manifest + '.tmp', manifest)
  // Explorer keys cached icon pixels by file path. Give a changed icon its own
  // stable content-based path without restarting Explorer or clearing caches.
  const iconBytes = fs.readFileSync(path.join(root, 'public', 'icon.ico'))
  const iconFolder = path.join(root, 'release', 'shortcut-icons')
  fs.mkdirSync(iconFolder, { recursive: true })
  const iconPath = path.join(iconFolder, createHash('sha256').update(iconBytes).digest('hex').slice(0, 16) + '.ico')
  fs.writeFileSync(iconPath, iconBytes)
  for (const launcher of ['打开播放器.cmd', '打开全屏歌词.cmd']) fs.writeFileSync(path.join(root, launcher), '@echo off\r\nstart "" wscript.exe //nologo "%~dp0launch-player.vbs"\r\n', 'ascii')
  const script = `
$ErrorActionPreference = 'Stop'
$taskAppFolder = $env:SEQUOIA_SHORTCUT_ROOT
$taskDesktopFolder = [Environment]::GetFolderPath('Desktop')
$taskShell = New-Object -ComObject WScript.Shell
$taskLink = $taskShell.CreateShortcut((Join-Path $taskDesktopFolder 'MiviPlayer 歌词播放器.lnk'))
$taskLink.TargetPath = Join-Path $env:SystemRoot 'System32\\wscript.exe'
$taskLink.Arguments = '//nologo "' + (Join-Path $taskAppFolder 'launch-player.vbs') + '"'
$taskLink.WorkingDirectory = $taskAppFolder
$taskLink.IconLocation = $env:SEQUOIA_SHORTCUT_ICON + ',0'
$taskLink.Description = 'MiviPlayer - always opens the latest completed update'
$taskLink.Save()
Write-Output (Join-Path $taskDesktopFolder 'MiviPlayer 歌词播放器.lnk')
`
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { env: { ...process.env, SEQUOIA_SHORTCUT_ROOT: root, SEQUOIA_SHORTCUT_ICON: iconPath }, encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) throw new Error(result.stderr || 'Could not update the desktop shortcut')
  console.log(result.stdout.trim())
}
if (require.main === module) module.exports(process.argv[2])
