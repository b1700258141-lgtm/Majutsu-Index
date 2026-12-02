# Majutsu Index

Majutsu Index（原墨聊）是一个基于 Kotlin、Jetpack Compose 和 Android WebView 的 DZMM 安卓客户端，主要改善手机上阅读长篇对话、继续剧情和浏览作品的体验。登录、角色卡、模型和会话沿用 DZMM 原站。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| [`app/src/main/java/`](app/src/main/java/) | 安卓界面、WebView、原生看图和应用更新 |
| [`app/src/main/assets/`](app/src/main/assets/) | 聊天排版、快捷语、论坛和作品弹层的网页适配 |
| [`app/src/main/res/`](app/src/main/res/) | 应用图标、主题和 Android 资源 |
| [`app/build.gradle.kts`](app/build.gradle.kts) | Android 构建配置和安装包版本 |
| [`gradle/wrapper/`](gradle/wrapper/) · [`build.ps1`](build.ps1) | Gradle Wrapper 和本地构建脚本 |

## 版本记录

以下版本号对应 APK。可公开下载的安装包见 [GitHub Releases](https://github.com/b1700258141-lgtm/Majutsu-Index/releases)。

| 版本 | 主要变更 |
| --- | --- |
| [0.5.9](https://github.com/b1700258141-lgtm/Majutsu-Index/releases/tag/v0.5.9) | 接入启动更新检查，下载校验后打开 Android 安装界面。 |
| 0.5.8 | 修复论坛作品和绘画详情的标签弹层无法展开、滚动和翻页。 |
| 0.5.7 | 修复月卡到账等弹窗被压成窄条的问题，调整底部抽屉和分类面板尺寸。 |
| 0.5.6 | 兼容新版聊天输入栏和带标签页的快捷语面板。 |
| 0.5.5 | 纯图片帖子使用 Android 原生图片页，支持滑动、缩放和返回。 |
| 0.5.4 | 修复论坛作品、帖子和画册的看图入口，改进通用图片查看器。 |
| 0.5.3 | 修复论坛分区抽屉，完善图片翻页、缩放和拖动。 |
| 0.5.2 | 调整分类和底部弹窗布局，为论坛图片预览增加图片地址回退。 |
| 0.5.1 | 修复首页分类面板裁切，优化草稿栏和弹层布局。 |
| 0.5.0 | 更名为 Majutsu Index，更新应用图标，加入「曜黑」阅读预设。 |
| 0.4.0 | 调整窄屏模型列表，恢复原站快捷语面板，扩充阅读主题。 |
| 0.3.1 | 改进手机端底部弹窗和聊天按钮的按压反馈。 |
| 0.3.0 | 恢复原站会话工具，加入继续聊天和 OOC 等草稿快捷操作。 |
| 0.2.0 | 加入阅读背景、字号调节和对白高亮。 |
| 0.1.0 | 首个安卓版本，接入 DZMM 会话、聊天设置与存档功能。 |
