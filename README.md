# weixin-opencode-bot

通过微信消息远程操控 OpenCode —— 基于腾讯 iLink 协议的微信 AI Bot。

```
微信用户 ──► iLink 协议 ──► weixin-opencode-bot ──► OpenCode SDK ──► 本地文件系统
   ◄────────────────────────────────────────────────────────────────────────────┘
```

在地铁上用微信让 OpenCode 帮你改代码、查日志、跑测试。

## 前置条件

| 依赖 | 最低版本 | 说明 |
|------|---------|------|
| **Node.js** | 18+ | 运行环境 |
| **OpenCode** | 已安装并配置 | SDK 通过 HTTP API 与 OpenCode 服务器交互 |
| **微信** | 手机端 | 扫码登录用 |

### 安装 OpenCode

请参考 [OpenCode 官方文档](https://opencode.ai/docs/zh-cn/) 安装 OpenCode。

## 安装

```bash
git clone https://github.com/yourname/weixin-opencode-bot.git
cd weixin-opencode-bot
npm install
```

### 依赖说明

**运行时依赖：**

| 包名 | 用途 |
|------|------|
| `@opencode-ai/sdk` | OpenCode SDK，通过 HTTP API 与 OpenCode 服务器交互 |
| [`weixin-ilink`](https://github.com/crazynomad/weixin-ilink) | 轻量 iLink 协议 SDK — QR 登录、消息收发、媒体上传 |
| `qrcode-terminal` | 在终端显示微信登录二维码 |

**开发依赖：**

| 包名 | 用途 |
|------|------|
| `typescript` | TypeScript 编译器 |
| `tsx` | TypeScript 即时执行（免编译运行 .ts） |
| `@types/node` | Node.js 类型声明 |

## 快速开始

### 1. 扫码登录微信

```bash
npm run login        # 终端显示 ASCII 二维码
npm run login:png    # 二维码渲染成图片自动弹出（推荐，Windows 终端字体不齐时用这个）
```

用微信扫码并确认。登录凭证保存在 `~/.weixin-opencode-bot/credentials.json`。

### 2. 配置（可选）

```bash
# 查看当前配置
npm run config

# 设置 OpenCode 服务器地址（默认 http://127.0.0.1:4096）
npm run config -- --opencode-url http://localhost:4096

# 设置工作目录
npm run config -- --cwd ~/projects/my-project

# 设置系统提示
npm run config -- --system-prompt "用简洁的中文回复"

# 多轮对话（默认开启，记住上下文）
npm run config -- --multi-turn false   # 关闭
npm run config -- --multi-turn true    # 开启（默认）
```

配置保存在 `~/.weixin-opencode-bot/config.json`。

### 3. 启动 OpenCode 服务器

如果还没有运行 OpenCode，请先启动：

```bash
opencode serve
```

或者如果 OpenCode 已经在运行，确保它监听在配置的地址上。

### 4. 启动 Bot

```bash
npm start
```

```
=== 微信 OpenCode Bot 已启动 ===
账号: df412faf283b@im.bot
OpenCode URL: http://127.0.0.1:4096
工作目录: /Users/you/projects/my-project
多轮对话: 开启
等待消息中...
```

现在在微信上给 Bot 发消息就能收到 OpenCode 的回复了。`Ctrl+C` 停止。

### 5. 后台运行（可选）

使用 PM2 让 Bot 在后台持续运行：

```bash
# 首次使用需编译 TypeScript
npm run build

# 启动后台运行
npm run pm2:start

# 查看状态
npm run pm2:status

# 查看日志
npm run pm2:logs

# 重启
npm run pm2:restart

# 停止
npm run pm2:stop

# 保存进程列表（开机自启需要）
npm run pm2:save
```

> 提示：PM2 支持开机自启。Linux/macOS 用户可运行 `pm2 startup`，Windows 用户可使用 `pm2-installer`。

## 主动推送：notify CLI

不需要 OpenCode，独立把消息推送到**已绑定**的微信（绑定 = 该微信给 bot 发过至少一条消息，iLink 回复协议要求先有来消息才有 context_token）。

```bash
npm run notify -- "消息内容"              # 发送文本
npm run notify -- --file report.md       # 发送文件内容（长文自动分段，适合周报/报告）
npm run notify -- --attach report.pdf    # 作为文件附件发送（微信显示文件卡片，需平台开放上传权限）
npm run notify -- --list                 # 查看登录凭证与已绑定的推送目标
npm run notify -- --to <userId> "消息"   # 指定目标（多账号绑定时）
```

**绑定推送目标**：启动 Bot（`npm start`）后，用你的微信给 bot 发一条任意消息——最近发信人自动成为默认推送目标（持久化在 `notify-target.json`）。之后推送不需要 bot 在运行。

**全局快捷命令**：项目根目录的 `wxsend.cmd`，复制到 PATH 里的任意目录后可在任何位置使用：

```bat
wxsend "黄金ETF已到目标位"
wxsend --list
```

**ZCode 用户**：`skills/weixin-notify/` 内置了同名 skill，安装到 `~/.agents/skills/` 后，对话里说"发到微信"即可自动触发。

> 注意：Windows 命令行传多行长文本会被换行拆断，长内容请写入临时文件后用 `--file`。文件附件能力依赖平台的媒体上传权限，未开放时返回 `ret:-2`，此时改用 `--file`（内容按文本发送）。

## 项目结构

```
weixin-opencode-bot/
├── src/
│   ├── index.ts             # 主入口：long-poll 循环 + 消息分发
│   ├── login.ts             # QR 扫码登录（终端二维码）
│   ├── login-png.ts         # QR 扫码登录（二维码渲染成图片弹出）
│   ├── notify.ts            # 主动推送 CLI（文本/文件内容/文件附件）
│   ├── config.ts            # 配置管理 CLI
│   ├── store.ts             # 状态持久化（凭证/游标/令牌/推送目标）
│   └── opencode/
│       └── handler.ts       # OpenCode SDK 集成
├── skills/
│   └── weixin-notify/       # ZCode skill（对话中自动触发推送）
├── wxsend.cmd               # 全局快捷命令入口
├── dist/                    # 编译输出目录（PM2 使用）
├── ecosystem.config.cjs    # PM2 配置文件
├── package.json
├── tsconfig.json
└── README.md
```

## 本地数据

所有数据存储在 `~/.weixin-opencode-bot/`，不会上传到任何服务器：

| 文件 | 内容 |
|------|------|
| `credentials.json` | 微信登录凭证（bot_token） |
| `config.json` | Bot 配置（服务器地址、参数） |
| `sync-buf.txt` | 消息游标（断点续传） |
| `context-tokens.json` | 会话令牌（per-user，主动推送依赖它） |
| `notify-target.json` | 默认推送目标（最后发信人） |
| `session-ids.json` | OpenCode 会话 ID（多轮对话用） |

删除该目录即可完全清除所有数据。

## 使用命令

在微信上发送以下命令：

| 命令 | 说明 |
|------|------|
| `新对话` | 开始新对话，清除上下文 |
| `/reset` | 同上 |
| `/clear` | 同上 |

## 注意事项

- **iLink 协议是实验性的** — 腾讯未正式公开文档，API 可能随时变更，不建议用于生产环境
- **Token 会过期** — 出现 session 过期提示时重新运行 `npm run login`
- **OpenCode 服务器** — 确保 OpenCode 服务器在 Bot 启动前运行

## 参考

本项目参考了 [weixin-claude-bot](https://github.com/crazynomad/weixin-claude-bot)。

## License

MIT
