<div align="center">

<img src="public/icon.png" alt="" width="72">

# MiviPlayer

**Windows 上的 Apple Music 客户端与全屏歌词播放器**

[下载 Windows x64](https://github.com/Ynnvei/MiviPlayer/releases/latest) · [版本记录](https://github.com/Ynnvei/MiviPlayer/releases) · [项目官网](https://tinyurl.com/miviplayer)

</div>

## 下载与使用

1. 从发布页下载 Windows x64 ZIP，完整解压到一个文件夹。
2. 双击 `MiviPlayer.exe` 启动。内置播放模式可在应用里连接 Apple Music，完整曲目播放需要有效订阅和系统 Microsoft Edge。
3. 从底部播放栏打开全屏歌词。在「账户与设置」可切换 macOS 或 iPad 布局，也可选择「软件更新 → 检查更新」。

## 界面预览

### 主页与资料库

在首页浏览 Apple Music 今日推荐，或从侧栏进入资料库、Favourite Songs 和其他歌单。

![MiviPlayer 实机主页，显示推荐封面、资料库侧栏和底部播放栏](https://raw.githubusercontent.com/Ynnvei/MiviPlayer/fbf0c4777c96d2936ec08c654300fc24fc28cb57/v1.1.39/home.png)

<details>
<summary>查看播放列表页面</summary>

![MiviPlayer 的播放列表页面](https://raw.githubusercontent.com/Ynnvei/MiviPlayer/fbf0c4777c96d2936ec08c654300fc24fc28cb57/v1.1.39/playlists.png)

</details>

### 全屏歌词

| macOS 布局 | iPad 布局 |
| :-- | :-- |
| [![陈奕迅《Lonely Christmas》的 macOS 布局](https://raw.githubusercontent.com/Ynnvei/MiviPlayer/fbf0c4777c96d2936ec08c654300fc24fc28cb57/v1.1.39/macos-layout.png)](https://raw.githubusercontent.com/Ynnvei/MiviPlayer/fbf0c4777c96d2936ec08c654300fc24fc28cb57/v1.1.39/macos-motion.gif) | [![王菲《梦中人》的 iPad 布局](https://raw.githubusercontent.com/Ynnvei/MiviPlayer/fbf0c4777c96d2936ec08c654300fc24fc28cb57/v1.1.39/ipad-layout.png)](https://raw.githubusercontent.com/Ynnvei/MiviPlayer/fbf0c4777c96d2936ec08c654300fc24fc28cb57/v1.1.39/ipad-motion.gif) |
| 大封面与紧凑的播放控件，右侧显示同步歌词。 | 封面、曲目信息、进度与音量集中在左侧。 |

点截图可查看静音动图。

## 主要功能

- **Apple Music 播放与资料库** · 浏览推荐、电台、专辑和歌单，搜索歌曲或艺人。支持播放队列、随机与循环、收藏及向可编辑歌单添加歌曲。
- **同步歌词** · 逐行跟随播放，有逐字时间轴时可开启逐字高亮。点歌词可跳转，支持修改字号和时间偏移，以及导入 LRC、TTML。
- **歌词来源与发音** · 优先使用 Apple Music，缺少匹配时从所选备用词源继续查找。可选 AMLL、QQ 音乐、网易云音乐和 LRCLIB，也可手动选择歌词版本。点「Aa」可显示粤拼、普通话拼音、日语或韩语罗马音。
- **封面与背景** · 全屏歌词可切换 macOS 或 iPad 布局，动态背景随封面取色，支持 AMLL 网格流体和旋转流体两种样式。
- **K 歌伴奏** · 点全屏歌词右上角的麦克风，开启实时伴奏分离并调节保留的人声音量。再次点击恢复原声。
- **AirPlay 2 与外部播放器** · Windows 11 x64 可向同一局域网内的 HomePod 等 AirPlay 2 设备投放。侧栏的「外部播放器模式」也可为受支持的系统播放器显示伴随歌词。

## 软件更新

从 **1.1.40** 开始，软件会在启动后检查 GitHub Releases，发现新版时显示提示。也可以在「账户与设置 → 软件更新」手动检查。点击「下载更新」，选择保存位置，下载完成后解压 ZIP 并运行新版。1.1.39 及更早版本可从发布页手动下载新版。

## 源码与许可

当前版本的源码位于对应版本标签，Windows ZIP 的 `licenses` 目录也附有对应源码和第三方许可。当前客户端结合 AMLL 组件，以 AGPL-3.0-only 发布。

[1.1.40 源码](https://github.com/Ynnvei/MiviPlayer/tree/v1.1.40) · [1.0.3 历史版本](https://github.com/Ynnvei/MiviPlayer/releases/tag/v1.0.3) · [反馈问题](https://github.com/Ynnvei/MiviPlayer/issues)
