<div align="center">

# MiviPlayer

**类 macOS Sequoia 的 Apple Music 播放器 · for Windows**

[官网 / Official site](https://tinyurl.com/miviplayer) · [使用说明](README-LYRICS.md) · [Releases 下载](https://github.com/Ynnvei/MiviPlayer/releases)

Electron + React + TypeScript · MIT License

</div>

---

## 界面预览

<div align="center">

### 彩色封面 · 流体背景

[![彩色封面 · 流体背景](media/poster-color.jpg)](media/demo-color.mp4)

### 黑白封面 · 灰阶背景

[![黑白封面 · 灰阶背景](media/poster-mono.jpg)](media/demo-mono.mp4)

</div>

> 点击缩略图播放演示（GitHub 需点击后播放）。

| | | |
|:--:|:--:|:--:|
| ![](media/shot-dachuan.jpg) | ![](media/shot-meiwei.jpg) | ![](media/shot-xianzhi.jpg) |
| **大船** — 田馥甄<br>暖橙与靛蓝的流体背景 | **美味情绪** — yourboyfriendsucks!<br>高饱和纯色背景 | **先知** — 田馥甄<br>黑白封面自动退化为灰阶 |
> 演示视频以 `ffmpeg -c copy` 流复制截取，未重新编码、未缩放、未调整码率，
> 逐帧哈希与原始录屏完全一致。

---

## 这是什么

MiviPlayer 是一个 **Windows 桌面音乐播放器**，界面参照 macOS Sequoia 的 Apple Music 客户端：
左侧是方形专辑封面与播放控制，右侧是全屏滚动歌词，背景由封面实时取色生成流动渐变。

与 Apple Music 客户端不同的是，**MiviPlayer 不接管播放**。它读取系统正在播放的曲目，
歌词与封面由它自己匹配，音频始终由你原本的音乐软件播放 —— 你在 Apple Music、
Spotify、QQ 音乐或网易云里播，它在旁边把歌词送到眼前。

## 特点

- **Apple Music 官方资源优先** — 官方歌词与动态封面优先获取，不可用时按词源优先级回退
- **封面取色的流体背景** — 实时取色生成流动渐变，S 形色带回卷摆动；黑白封面自动退化为灰阶
- **逐行跟随** — 当前句高亮，前后句依次淡出，只显示原文整句
- **词源优先级** — 五大数据源可拖动排序并自动保存，按序查找与回退
- **毛玻璃菜单** — 透明毛玻璃三点菜单，展开/收起动画
- **控件自动隐去** — 鼠标静止时控件淡出，只留歌词与背景
- **中英混排** — 简繁自动转换，长句逐行错落排布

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
├─ media/          # README 展示用的视频与截图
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

- [README-LYRICS.md](README-LYRICS.md) — 歌词功能当前使用说明
- [EFFECT-REFERENCE.md](EFFECT-REFERENCE.md) — 背景效果实现参考
- [CLIENT-NOTES.md](CLIENT-NOTES.md) — 开发记录
