# Penlili 0.1.17 验证记录

| 项目 | 已验证结果 |
| --- | --- |
| 安装包源码 | cdd67eb4adaa68c700e924d9fc27667c34969661 |
| 构建与安全检查 | Android Release 签名、ABI、离线资源和启动资源校验通过。类型检查和 62 项自动化测试通过。 |
| Android 运行环境 | Android 15 API 35，x86_64 模拟器，540×1200，240 dpi，飞行模式。ARM64 与 x86_64 的 JS bundle、Android Manifest、离线模型页面与启动原图逐字节相同。 |
| 功能回归 | 离线三维加载、摸头、重复戳脸、空白区域拖动旋转、喂食、余额从 18 点扣到 14 点、切后台、重启恢复、深色模式和轻量模式入口通过。录屏长 22 秒。 |
| 3D 资产 | 16 个关节、12 个面部变形目标、14 段动作和程序化待机。移动端 GLB 为 63,116 三角面，约 3.04 MB。 |
| 软件环境性能 | Linux 双核 SwiftShader 在 330×424 CSS px、DPR 1.5 下测得 6–8 FPS。Android 模拟器在轻量模式的短时取样中记录 63 帧，P50 97 ms、P90 150 ms。样本未达到 30 FPS 或 60 FPS。 |
| 尚未验证 | ARM64 实体手机的持续帧率、温升和耗电，及不同系统 WebView 的差异。 |
| 体验数据 | 聊天能量使用本机模拟的收发事件。实际线上发放与多人余额同步尚未接入。 |
| 视觉边界 | 手机端使用可交互的近似光学材质，衣料微褶和眼内折射的精度仍低于参考插图。原始图片和三视图仅在对话中可见，未能归档原文件。 |

[构建及 Android 真正运行记录](https://github.com/CharlonautArx/Penlia/actions/runs/46280420938)
[模型结构、授权与重建方式](https://github.com/CharlonautArx/Penlia/tree/cdd67eb4adaa68c700e924d9fc27667c34969661/assets/penlili)
