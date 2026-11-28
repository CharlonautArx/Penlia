# 朋聊聊天配色与会话切换修复

基线为与用户录屏一致的 Liquid Glass 定向体验版，包名 `app.penlia.mobile.liquidglass.targeted`。ARM64 APK 来自 [902baba](https://github.com/CharlonautArx/Penlia/commit/902baba3dfc948713501da3a1857cfadd64c9be9)，沿用上个定向体验版的签名。Android 15 模拟器使用客户端 JavaScript 逐字节相同的 x86_64 Release。

浅色单聊和群聊截图均测到背景 `#F1F1F1`、发送文字气泡 `#A1E4FD` 和接收文字气泡 `#FFFFFF`。单聊深色内容区在同设备升级前后逐像素一致。相册选取并保存的聊天壁纸在升级后继续显示。

同设备复现旧版快速切栏时的操作文字透出。新版通过五栏切换、离开已展开行再返回、左滑置顶、标为未读、不显示和搜索恢复。PNG 和 MP4 均来自 Android 模拟器。ARM64 实体手机验收仍待完成。

[ARM64 构建与签名检查](https://github.com/CharlonautArx/Penlia/actions/runs/46178286950) · [Android 15 模拟器验收](https://github.com/CharlonautArx/Penlia/actions/runs/46180147731)
