# Windows Apple Music 后台跳转调查（2026-11-29）

当前交付版仍在本地阻止 Apple Music 跳转并显示胶囊提示。没有把下面的实验接口混入发行程序。

用户要求：点击歌词后实际音频跳转；不切换前台、不闪出 Apple Music、不移动鼠标。播放源仍是 Windows 原生 Apple Music。

最新复核：用户明确原实现位于 `C:/Users/亦樊/Doubao/chats/2026-11-09/new-chat/AppleMusicLyrics`，完整路径为 `/api/cmd` → `SmtcBridge.command` → 异步工作线程 → `apple_uia.set_position`，对 `LCDScrubber` 调用 COM RangeValue.SetValue。用户进一步确认：它在播放中能跳，但也会带出 Apple Music 窗口。独立验证了由前台播放器调用 `LockSetForegroundWindow` 后再执行旧控制的方法：虽然锁定返回成功，Apple Music 仍被带到前台。用户与原生采样均确认弹窗，故该原型失败，不进入发行程序。

原型窗口为“MiviPlayer · 后台跳转验证”，用户已实际点击测试。结果在 `guarded-seek-result.json`：lockAcquired=true，focusUnchanged=false。研究代码、结果及临时 Koffi 运行库仅在项目上级 `_work/player-effect-20261129/apple-seek-research/`，未包含在 MiviPlayer 发行包。继续保留正式版的本地禁止提示；不要把遮盖窗口、抢回焦点或该失效锁当成已解决的后台接口。

## 已验证的部分

- 本机 Apple Music 为 `1.1792.39942.0`，原生播放通过 `AMPLibraryAgent.exe` 的独立后台引擎工作。
- 标准 Windows 媒体会话的 seek 可能只返回接受请求，并未改变音频；原有实测已经排除此路径。UI 自动化 Invoke 曾激活窗口，也已从发行代码排除。
- 安装包的 `AMP.Core.winmd` 定义了 `IAMPLibrary`（`F707A913-E0CE-4FD4-BCE3-425DD153285B`），代理由本机安装包的 `AMPLibraryAgent.Proxies.dll` 提供。
- 独立实验进程在内存注册代理工厂后，先 `CoCreateInstance` 获取 `IUnknown`，再 `QueryInterface` 到 `IAMPLibrary`，成功读取版本。直接在创建时请求 `IAMPLibrary` 曾返回类未注册；先获取 IUnknown 的路径有效。
- 对实验进程自己的 PID 做 `Setup`，返回成功且指向现有后台引擎；配对 `Cleanup` 成功。未调用输入、激活或 UI 自动化 API，未写注册表或 Apple 配置。
- 安装包内可见 `SetPosition`（命令 5010）、`SetPositionWithConfirmation`（5011），以及 `GetPlayQueueState`（5030）。命令封装字段为 `cid`、`subsystem-id`、`command-id`、`dbid`、`command-params`；播放子系统为 2，位置参数为 `time`。
- 目前仅发送过只读的播放队列查询。该接口返回十六进制编码的 binary plist，其中错误为 `0x234f`，对应 `No media app kind set`。没有发送上述位置命令，也没有据此声称跳转成功。

## 未解决的接入问题

每个新建的 IAMPLibrary 对象还需要应用类型与客户端生命周期。`MediaAppStarting` 会注册客户端并连接共享的 `MusicAppConnection`。这与“读取一个已有播放器对象”的行为不同；实验客户端退出或清理时是否会影响用户原生会话，尚未验证。

因此没有直接调用额外的 `MediaAppStarting`，也没有通过改写内存、注入客户端、调用前台控件来跳过这层状态。当前证据说明有可研究的内部控制路径，不能说明它已经满足用户的后台跳转要求。

后续验证应先在隔离会话确认附加客户端的完整生命周期：连接、读取当前曲目、断开后原生客户端继续正常工作。之后才测试前后跳转，并同时记录歌曲标识、实际媒体位置与前台窗口，确认结果后才能考虑接入发行版。

MusicKit 网页播放器能控制自己的播放会话，但不能据此宣称已控制原生 Windows 客户端；它需要另外的播放入口与授权，不是当前需求的直接替代。

## 本地证据与公开参考

本地实验脚本、元数据描述与静态分析只放在项目上级的 `_work/player-effect-20261129/apple-seek-research`。复制的代理 DLL 仅用于本机实验，不随本播放器分发。打包文件列表已经检查，不包含该目录或代理 DLL。

- [wine-engine-for-apple-music](https://github.com/Terrails/wine-engine-for-apple-music)：说明相同版本的后台引擎、私有 COM 与内部 Player 对象；该项目运行自己的引擎会话，不能直接证明能安全附加本机正在运行的原生播放器。
- [windows-apple-music-remote](https://github.com/ahmetberber/windows-apple-music-remote)：使用 SMTC 读状态、UI 自动化处理 seek，仍需独立验证音频是否跳转及是否改变前台。

以上参考仅用于调查；发行实现没有引入这些项目的引擎、兼容层或实验二进制。
