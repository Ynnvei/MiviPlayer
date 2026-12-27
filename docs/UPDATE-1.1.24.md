# MiviPlayer 1.1.24 · 退出歌词后保持 K 歌伴奏

开启 K 歌后，关闭全屏歌词、返回主页、搜索或资料库仍保持伴奏。重新进入歌词时，话筒保持开启，人声音量沿用当前设置。

此前 ClientApp 在歌词视图关闭时主动调用 karaoke.release，导致采集和输出被释放并恢复原声。本版删除这处页面退出与音频停止的绑定，让应用层的 useKaraoke 继续处理同一条音频链路。点击原声/伴奏仍沿用原有平滑混合；退出账号、切换输出路由、处理错误、页面实际销毁或退出软件仍正常释放资源。

用户已作废全局 Liquid Glass 候选版。本版以已发布 1.1.22 对应源码恢复界面，运行源码仅改变上述一处生命周期逻辑。没有更换模型、改动音频混合或重新设计界面；此前草稿保留为被拒绝记录，不随本版启用。

验证先在原版复现退出歌词后会话丢失，再用同一回归检查修正后经过主页、资料库和搜索仍保留同一会话、开启状态且不再发送停止/重复启动。桌面隔离测试使用公开音频核对实际模型输出、关闭歌词后采集继续、返回歌词状态保持，以及显式停止后的清理。没有录制用户订阅音频或写入真实账号。

结果见 docs/verification/karaoke-persistence-release.json、karaoke-native-packaged.json、karaoke-clean-first-run.json 和 package-integrity.json。原有模型音质与不同硬件下的启动延迟没有新增保证。对应 AGPL 源码随包附带在 licenses/MiviPlayer-1.1.24-Corresponding-Source.zip。
