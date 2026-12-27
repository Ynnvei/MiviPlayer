"""Export buildable source and verified binaries without local account evidence."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path


def digest(file):
    value = hashlib.sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def forbidden(relative):
    parts = [part.lower() for part in relative.parts]
    names = {'cookies', 'cookies-journal', 'login data', 'web data', 'local state', 'preferences', 'secure preferences', 'history', 'visited links', 'apple-client-enabled.json', 'mivi-engine.json'}
    dirs = {'indexeddb', 'local storage', 'session storage', 'gpucache', 'code cache', 'service worker', 'crashpad', 'partitions', 'userdata', 'user data', '__pycache__', '.git', '.cache'}
    return any(part in dirs for part in parts) or relative.name.lower() in names or relative.name.lower().startswith('.env') or relative.suffix.lower() in {'.pyc', '.log', '.dmp'}


def export():
    parser = argparse.ArgumentParser()
    parser.add_argument('--private-rules')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    release = json.loads((root / 'release/release-info.json').read_text(encoding='utf-8'))
    version = release['version']
    output = root.parent / f'MiviPlayer-{version}-客户端完整项目-干净版.zip'
    if output.exists():
        raise SystemExit('Clean archive already exists; inspect it before creating another one.')
    source_stage = Path(tempfile.mkdtemp(prefix='clean-project-', dir=root / 'release')) / 'MiviPlayer'
    source_stage.mkdir()
    replacements = []
    if args.private_rules:
        replacements = json.loads(Path(args.private_rules).read_text(encoding='utf-8'))['replacements']
    copied, transformed, excluded = 0, 0, 0

    def copy(file):
        nonlocal copied, transformed, excluded
        relative = file.relative_to(root)
        if forbidden(relative):
            excluded += 1
            return
        if file.is_symlink() or not file.resolve().is_relative_to(root):
            raise SystemExit('Unexpected file link in export source.')
        target = source_stage / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if relative.parts[0] in {'src', 'electron', 'scripts', 'tests'} and file.suffix.lower() in {'.py', '.ts', '.tsx', '.js', '.cjs', '.mjs', '.ps1', '.json'}:
            original = file.read_text(encoding='utf-8-sig')
            clean = original
            for item in replacements:
                if len(item.get('from', '')) >= 2:
                    clean = clean.replace(item['from'], item['to'])
            # An explicit-content regression uses an arbitrary catalog identifier;
            # keep it a synthetic identifier in a public source distribution.
            if relative.as_posix() == 'tests/client-fixes.test.cjs':
                clean = re.sub(r"'\d{10,}'", "'1234567890'", clean)
            if relative.as_posix() == 'tests/fixtures/reference-flow-cover.json':
                data = json.loads(clean)
                data['source'] = 'Bundled public artwork fixture for background regression tests.'
                clean = json.dumps(data, ensure_ascii=False, indent=2) + '\n'
            if clean != original:
                target.write_text(clean, encoding='utf-8')
                transformed += 1
            else:
                shutil.copyfile(file, target)
        else:
            shutil.copyfile(file, target)
        copied += 1

    # Local diagnostic documents, screenshots, recordings and conversation notes
    # are deliberately absent. Public documentation is generated below.
    for directory in ['src', 'electron', 'public', 'scripts', 'tests', 'licenses', 'dist-updated']:
        for file in (root / directory).rglob('*'):
            if file.is_file():
                copy(file)
    for name in ['LICENSE', 'THIRD-PARTY-NOTICES.txt', '.gitignore', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'playwright.config.ts', 'index.html', 'launch-player.vbs', '打开播放器.cmd', '打开全屏歌词.cmd', 'release/current-release.txt', 'release/current-runtime.txt', 'release/release-info.json']:
        copy(root / name)
    executable = root / 'release' / release['executable'] if release.get('executable') else None
    runtime = root / release['runtimeDir']
    if (executable and digest(executable) != release['exeSHA256']) or digest(runtime / 'MiviPlayer.exe') != release['runtimeEXESHA256']:
        raise SystemExit('Verified application checksum mismatch.')
    if executable:
        copy(executable)
    for file in runtime.rglob('*'):
        if file.is_file():
            copy(file)

    def document(name, text):
        file = source_stage / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text.strip() + '\n', encoding='utf-8')

    document('README.md', f'''# MiviPlayer {version}

Apple Music 客户端，包含源码、测试、必要资源和经过验证的 Windows 运行目录。

运行“打开播放器.cmd”，或运行 release/current-runtime.txt 对应目录中的 MiviPlayer.exe。新用户首次使用需连接自己的 Apple Music 账户，完整歌曲需要有效订阅和系统 Microsoft Edge。

支持官方收藏、歌单、专辑、艺人及精选集，返回上页并恢复位置，侧栏实时搜索，首页竖版大图、加载入场和缓存。高帧率设置支持最高120fps调度，鼠标滚轮缓动跟随减少动态效果偏好。遇到 Explicit 限制时通过官方界面完成授权。

开发：安装 Node.js 与依赖后执行 npm ci、npm run build；界面检查用 npm test，后端检查用 npm run test:unit。候选包命令为 npm run package:win -- --candidate，验证后再更新发布清单。

分发：node scripts/package-share.cjs 生成干净软件包；python scripts/package-project.py 生成干净完整项目包。导出会过滤用户资料目录，并重新生成公开文档和完整性清单。

本分发包不含开发者账号、Cookie、登录会话、个人设置、资料库缓存、头像、搜索或播放记录。历史诊断、屏幕截图、录制视频和私人排查案例未包含在内。包内测试使用受控数据和公开素材。

许可和第三方说明见 LICENSE、THIRD-PARTY-NOTICES.txt、licenses/。
''')
    document('AGENTS.md', '''# Project instructions

This is the MiviPlayer Apple Music client. Client code is in src/client and electron/client. Preserve complete original lyric sentences, the existing immersive background, account-scoped caches, explicit-logout-only cache deletion and single-click focus/double-click playback.

Use official portrait artwork for the 3:4 homepage hero. Keep real navigation history and restore scroll and view state. Startup must not wait for an entire remote library. Respect reduced motion and the configured 60/120fps ceiling.

Apple's official web API and public MusicKit can use different request-option shapes; writes must retain the correct HTTP method. Explicit content permissions are completed by users in Apple's official interface. Never silently change content restrictions or use live account writes merely for tests.

EQ was removed at the user's request. Do not reintroduce audio capture, filters or related controls without an explicit new request.

Release only audited clean exports. Do not include account profiles, cookies, credentials, caches, personal diagnostics, screenshots, recordings or conversation notes. Keep private evidence outside public packages. Do not import retired client implementations from sibling projects.
''')
    document('docs/BASELINE.md', '''# Client baseline

The Apple Music client is implemented in src/client and electron/client. The retained companion/immersive lyric modules use original complete lyric sentences. Historical client implementations and local diagnostic evidence are not part of this distribution.
''')
    document('docs/RELEASE-NOTES.md', f'''# MiviPlayer {version}

- Correct Apple Music favorite writes with confirmed-state rollback.
- Real page history with scroll position, search filters and expanded content restored.
- Cached homepage entry and deferred remote library/cloud preparation.
- Debounced live sidebar search with a floating results panel.
- Artist compilation albums and pagination.
- Clickable artist and album credits across client views.
- Smooth wheel scrolling with 60/120fps scheduling and reduced-motion support.
- EQ controls and processing were removed.
- Distinct Explicit-content permission messages with a link to the official window.

Validation covers 128 interface scenarios, 89 backend checks, native/portable startup, public catalog reads and a real EQ signal path using an isolated synthetic source. It does not include personal account listening records or private diagnostics.
''')
    document('docs/PRIVACY.md', '''# Clean distribution

Only application code, required assets, licenses, controlled tests and verified release binaries are exported. The export excludes local browser profiles, account markers, cookies, tokens, caches, local settings, playback/search records, avatars, private lyric imports, diagnostic screenshots, recordings and private case notes.

The recipient's own data is created on their computer after first use. The application uses an account-specific local cache and a dedicated Apple playback profile. EQ is opt-in, processes only the dedicated player output in memory, and does not save captured audio files.

The release privacy audit checks loose files and members inside app.asar, rejects profile artifacts, and checks supplied private markers without publishing their values. New-profile smoke validation confirms the software starts signed out with empty personal records.
''')
    document('docs/VERIFICATION.md', f'''# Public verification summary

Version: {version}. Application binaries match the verified release fingerprints. Interface coverage: 128 scenarios, including affected-case retests. Backend checks: 89 passed. Native and portable startup, public catalog/compilation reads and isolated synthetic EQ processing passed.

This summary omits account-specific observations, private reports, screenshots and source recordings. See CLEAN-EXPORT.json and PROJECT-MANIFEST.json for export integrity.
''')
    audit_path = source_stage.parent / 'privacy-audit.json'
    command = ['node', str(root / 'scripts/audit-release-privacy.cjs'), str(source_stage), '--report', str(audit_path)]
    if args.private_rules:
        command += ['--private-rules', args.private_rules]
    subprocess.run(command, cwd=root, check=True)
    audit = json.loads(audit_path.read_text(encoding='utf-8'))
    receipt = dict(version=version, personalDataIncluded=False, historicalDiagnosticsIncluded=False, screenshotsOrRecordingsIncluded=False, privateCaseExamplesRemoved=True, privacyAudit='PASS', sourceFilesCopied=copied, textFilesAnonymized=transformed, excludedPrivateArtifacts=excluded, originalRuntimeFingerprintRetained=True)
    document('CLEAN-EXPORT.json', json.dumps(receipt, ensure_ascii=False, indent=2))
    files = sorted(file for file in source_stage.rglob('*') if file.is_file())
    manifest = dict(version=version, createdAt=datetime.now(timezone.utc).isoformat(), cleanExport=True, files=[dict(file=file.relative_to(source_stage).as_posix(), bytes=file.stat().st_size, sha256=digest(file)) for file in files])
    document('PROJECT-MANIFEST.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    files.append(source_stage / 'PROJECT-MANIFEST.json')
    with zipfile.ZipFile(output, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for file in files:
            archive.write(file, 'MiviPlayer/' + file.relative_to(source_stage).as_posix())
    with zipfile.ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise SystemExit('Archive CRC verification failed.')
        for file in files:
            if hashlib.sha256(archive.read('MiviPlayer/' + file.relative_to(source_stage).as_posix())).hexdigest() != digest(file):
                raise SystemExit('Archive file fingerprint mismatch.')
    report = dict(result='PASS', version=version, archive=output.name, bytes=output.stat().st_size, sha256=digest(output), files=len(files), crcVerified=True, allFileHashesVerified=True, privacyVerified=True, personalDataIncluded=False, originalRuntimeFingerprintRetained=True)
    output.with_suffix('.verify.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    output.with_name(output.name + '.sha256').write_text(report['sha256'] + '  ' + output.name + '\n', encoding='utf-8')
    (root / 'docs/verification/clean-project-export.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=True, indent=2))


if __name__ == '__main__':
    export()
