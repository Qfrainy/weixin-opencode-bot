---
name: weixin-notify
description: 发送消息/文件内容到用户的微信（基于本机 weixin-opencode-bot 的推送 CLI）。凡用户要求"发到微信""微信通知我""推送周报/提醒/结果到微信"，或要把任何内容送达微信时使用——即使没有明说"notify"或"微信推送"。
---

# 微信推送

通过本机已部署的微信 bot（iLink 协议）向用户绑定的微信发送文本、文件内容或文件附件。

## 前提

- 项目位置：`C:\work\weixin-opencode-bot`（凭证保存在 `~/.weixin-opencode-bot/credentials.json`）
- 推送是独立的 CLI 调用，**不依赖**后台 bot 服务是否在运行
- 只能发给"已绑定"的微信：目标微信必须给 bot 发过至少一条消息（iLink 回复协议要求 context_token）
- **令牌时效（重要）**：context_token 有有效期与回复次数预算（约 1~2 周或数次回复后耗尽）。推送报 `errcode -2` 时，请提醒用户"在微信里给 bot 发一条任意消息"刷新令牌，然后重试一次。每周一自动化推送前若失败，同样提醒。

## 发送方式（Git Bash / 任意 shell）

```bash
cd /c/work/weixin-opencode-bot
npm run notify -- "消息内容"            # 纯文本
npm run notify -- --file /path/to/a.md  # 文件内容按文本发送（长文自动分段，周报用这个）
npm run notify -- --attach /path/a.pdf  # 真文件附件（平台未开放权限时报 ret:-2，改用 --file）
npm run notify -- --list                # 查看登录凭证与绑定目标状态
```

注意：

- 多行长文本**先写入临时文件再用 `--file` 发送**——Windows 命令行会把带换行的参数拆断（CLI 已做拼接兜底，但文件方式最稳）
- 发送成功输出 `✅ 已推送到 <userId>（...）`，失败 exitCode=1 且有明确中文报错
- 内容里的数字和链接必须真实，不得编造（这是用户的投资周报/信号通道）
- **测试要节制**：每次真实发送都会消耗令牌回复预算，调试时优先用 `--list`（不消耗）

## 排错

| 现象 | 处理 |
|---|---|
| `errcode -2`（invalid arguments / prepare failed） | **绑定令牌过期或配额耗尽**。提醒用户在微信里给 bot 发一条任意消息刷新令牌，收到新令牌后重试一次 |
| `errcode -14`（session timeout） | **bot 登录凭证过期**。运行 `npm run login:png`，二维码图片自动弹出，用户手机微信扫码确认 |
| `未找到登录凭证` | 同上，运行 `npm run login:png` |
| `没有推送目标` | 用户需用该微信给 bot 发一条任意消息完成绑定（bot 服务需在运行：`npm start`） |
| 绑定后想换目标微信 | 新微信给 bot 发一条消息即可，最近发信人自动成为默认目标 |
