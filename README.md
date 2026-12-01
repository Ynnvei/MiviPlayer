<div align="center">

# MiviPlayer

**Desktop lyrics & artwork companion for Windows**

[官网 / Official site](https://tinyurl.com/miviplayer) · [中文文档](README-zh-CN.md) · [使用说明](README-LYRICS.md)

Electron + React + TypeScript · MIT License

</div>

---

MiviPlayer 是一个 Windows 桌面歌词与封面伴侣应用。它读取系统正在播放的曲目，
优先获取 Apple Music 官方歌词与动态封面，配合流体背景、逐行跟随高亮与可拖动的
词源优先级排序，呈现全屏歌词视图。

## 功能

- **官方歌词与动态封面优先** — Apple Music 官方资源优先，多词源回退
- **流体背景** — 封面取色生成流动渐变，S 形色带回卷运动
- **逐行跟随** — 当前句高亮，前后句淡出
- **词源优先级** — 可拖动排序，自动保存，按序查词与回退
- **毛玻璃菜单** — 透明毛玻璃三点菜单，展开/收起动画
- **多播放源** — 系统媒体会话、Apple Music、本地音频

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面壳 | Electron 35 |
| 界面 | React 19 + TypeScript |
| 构建 | Vite 6 + electron-builder |
| 歌词 | 自研多源调度 + OpenCC 简繁转换 |
| 测试 | Playwright |

## 目录结构

```
.
├─ src/            # React 界面（组件、歌词、背景渲染）
├─ electron/       # 主进程、preload、系统媒体与 Apple 资源访问
├─ scripts/        # 打包与素材处理脚本
├─ tests/          # Playwright 端到端测试
├─ public/         # 图标、演示封面与音频
├─ screenshots/    # 界面截图
└─ website/        # 官网静态站（EdgeOne Pages 部署包）
```

## 本地开发

```bash
npm install
npm run desktop:dev     # 启动 Vite + Electron 开发模式
```

其他命令：

```bash
npm run build           # 类型检查 + 生产构建
npm test                # Playwright 测试
npm run package:win     # 打包 Windows 安装程序
npm run package:share   # 打包对外分享的免安装 zip
```

## 字体说明

界面使用的 **SF Pro** 与 **PingFang SC（苹方）** 属于 Apple 专有字体，
版权与授权条款归各自权利人所有，因此 **未随本仓库分发**。

`src/fonts.css` 中每个 `@font-face` 都先声明 `local()` 回退，因此：

- macOS 或已安装苹方的系统会自动使用系统字体，无需任何配置；
- Windows 上会回退到系统默认字体，界面依然可用；
- 如需完全一致的排版，请自行将对应字体文件放入 `public/fonts/`
  （`PingFangSC-Regular.ttf`、`PingFangSC-Medium.ttf`、`PingFangSC-Semibold.ttf`、
  `sf-pro.ttf`），该目录已被 `.gitignore` 排除。

## 安装包

Windows 安装包通过 GitHub **Releases** 分发（单文件超过 Git 仓库 100MB 限制，
无法直接入库）。前往 [Releases](https://github.com/Ynnvei/MiviPlayer/releases) 下载
`MiviPlayer-1.0.3-Windows-x64.zip`，解压后运行 `MiviPlayer.exe` 即可。

## 许可证

代码以 [MIT](LICENSE) 协议开源。第三方组件许可见 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)。

专辑封面、Apple Music 图标、第三方歌词与音频，以及 SF Pro / 苹方字体，
版权均归各自权利人所有，不适用本项目的 MIT 协议。

## 文档

- [README-zh-CN.md](README-zh-CN.md) — 中文说明与版本演进
- [README-LYRICS.md](README-LYRICS.md) — 歌词功能当前使用说明
- [EFFECT-REFERENCE.md](EFFECT-REFERENCE.md) — 背景效果实现参考
- [CLIENT-NOTES.md](CLIENT-NOTES.md) — 开发记录
