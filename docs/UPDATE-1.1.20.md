# MiviPlayer 1.1.20

全屏歌词的三点菜单新增两种背景样式：网格流体（AMLL Mesh Gradient）和旋转流体（AMLL Pixi）。主客户端与外部播放器伴随模式使用相同的设置并自动保存；首次默认网格流体。

背景采用用户确认的 AMLL 六封面对照样片中的两种实现。保留原版颜色处理、网格、图层、模糊和运动公式；宿主统一管理 0.70 运动时钟、2.4 秒可中断切歌过渡、60/120 调度、窗口隐藏暂停和减少动态效果。无法创建 WebGL 时使用既有 Canvas 背景回退。

歌词、账号、资料库、播放、AirPlay 和 K 歌功能沿用上一版。此版本不包含样片封面、参考录屏、LyricsBlossom 代码或个人账号数据。

AMLL 上游：https://github.com/amll-dev/applemusic-like-lyrics ，固定版本 9db9236818464ce83f696ee9c5ff0e5395cb744a。AMLL 使用 AGPL-3.0-only；组合程序按 GNU AGPL v3 分发，既有 MiviPlayer 原始代码的 MIT 授权保留在 licenses/LICENSE-MiviPlayer-MIT.txt。安装包附有对应源码压缩包和第三方许可证。开发者可使用源码包中的 npm ci、npm run build 重建界面，使用 node scripts/package-native.cjs 构建原生目录。
