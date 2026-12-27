const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { audit } = require('./audit-release-privacy.cjs');

const root = path.resolve(__dirname, '..');
execFileSync(process.execPath, [path.join(__dirname, 'verify-client-package.cjs')], {
  cwd: root, stdio: 'inherit', windowsHide: true,
});
const info = require('../docs/verification/package-integrity.json');
const name = `MiviPlayer-${info.version}-Windows-x64`;
const output = path.join(root, '..', name + '-纯净版.zip');
if (fs.existsSync(output)) throw new Error('The sharing ZIP already exists; inspect it before replacing it.');

const runtime = path.join(root, info.runtimeDir);
const rulesIndex = process.argv.indexOf('--private-rules');
const privacy = audit(runtime, rulesIndex >= 0 ? process.argv[rulesIndex + 1] : undefined);
if (privacy.result !== 'PASS') throw new Error('Release privacy audit failed: ' + JSON.stringify(privacy.issues));

const source = `licenses/MiviPlayer-${info.version}-Corresponding-Source.zip`;
if (!fs.existsSync(path.join(root, source))) throw new Error('Build the matching corresponding source archive first.');
const noticeFiles = {
  [source]: path.join(root, source),
  'licenses/LICENSE.txt': path.join(root, 'LICENSE'),
  'licenses/THIRD-PARTY-NOTICES.txt': path.join(root, 'THIRD-PARTY-NOTICES.txt'),
  'licenses/LICENSE-AMLL-AGPL-3.0.txt': path.join(root, 'licenses/LICENSE-AMLL-AGPL-3.0.txt'),
  'licenses/FONT-NOTICE.txt': path.join(root, 'licenses/baseline/FONT-NOTICE.txt'),
};
const guide = [
  `MiviPlayer ${info.version} — Windows x64 纯净版`,
  '',
  '完整解压并保留文件夹，在其中双击 MiviPlayer.exe。运行不需要 Node.js。',
  '点击连接 Apple Music，在 Apple 官方窗口完成登录。完整曲目播放需要有效订阅与系统 Microsoft Edge。',
  '在「账户与设置」可切换 macOS 或 iPad 播放器样式。',
  '压缩包不含账号、登录会话、个人缓存、播放记录或个人设置。',
  '对应源码、授权与第三方声明在 licenses 文件夹中，SHA256.txt 可校验主程序。',
  '',
].join('\r\n');

const zip = JSON.parse(execFileSync('python', ['-X', 'utf8', path.join(__dirname, 'package-share-zip.py')], {
  cwd: root, windowsHide: true, encoding: 'utf8',
  input: JSON.stringify({
    runtime, output, name, runtimeFiles: info.runtimeFiles, noticeFiles,
    textFiles: {
      '使用说明.txt': '\ufeff' + guide,
      'SHA256.txt': info.runtimeEXESHA256 + '  MiviPlayer.exe\r\n',
      'PRIVACY-AUDIT.json': JSON.stringify(privacy, null, 2),
    },
  }),
}));

const report = {
  result: 'PASS',
  version: info.version,
  archive: path.basename(output),
  archiveBytes: zip.bytes,
  archiveSHA256: zip.sha256,
  executableSHA256: info.runtimeEXESHA256,
  directRuntime: true,
  privacyVerified: true,
  personalDataIncluded: false,
};
fs.writeFileSync(path.join(root, 'docs/verification/clean-software-privacy.json'), JSON.stringify(privacy, null, 2));
fs.writeFileSync(path.join(root, 'docs/verification/share-release.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
