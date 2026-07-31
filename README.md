# Codex 用量桌面小组件

一个面向 Windows 10/11 的轻量桌面小组件，从本机 Codex 会话事件中显示额度、重置倒计时、Credits、当前会话 Token 与工作状态。

## 功能

- 自动识别一个或多个额度窗口，并优先展示最接近耗尽的窗口
- Codex 产生新活动后快速同步，重置倒计时每秒更新
- 显示 Credits、输入/缓存输入/输出 Token 与工作状态
- 75% 和 90% 阈值通知，每个重置周期只提醒一次
- 支持托盘、始终置顶、随 Windows 登录启动和窗口位置记忆
- 支持主题主色与透明度调整
- 透明无边框卡片，适配常见 Windows 显示缩放
- 无需账号密码、网页抓取或云端服务

## 隐私

应用默认读取：

```text
%CODEX_HOME%\sessions
```

未设置 `CODEX_HOME` 时读取：

```text
%USERPROFILE%\.codex\sessions
```

解析器只处理 `token_count` 用量事件，并仅保留额度窗口、Credits、Token 统计、事件时间和会话文件标识。工作状态检测只识别任务生命周期与工具状态标记。提示词、回复正文、工具输入和工具输出不会进入应用状态或日志，所有设置均保存在本机。

## 本地开发

需要 Node.js、pnpm，以及 Windows 10/11 x64。

```powershell
pnpm install
pnpm test
pnpm start
```

生成 Windows 安装程序和便携版：

```powershell
pnpm pack:win
```

构建结果位于 `release` 目录。首次运行未签名安装包时，Windows SmartScreen 可能显示提醒。

## 技术说明

- Electron + TypeScript + 原生 HTML/CSS
- Electron 上下文隔离和沙箱已开启
- 渲染层不能直接读取文件系统
- Windows 文件事件之外还有轻量轮询兜底，以应对偶发的目录变更漏报
- 本地 Codex 会话事件并非公开稳定 API，格式不兼容时应用会保留最后一次有效数据并提供官方 Usage 面板入口

## 免责声明

本项目是非官方社区工具，与 OpenAI 无隶属或背书关系。“Codex”和“OpenAI”是其各自所有者的商标。

## 许可证

[MIT](LICENSE)
