// 微信推送 CLI：把文本/文件内容/真文件附件发到已绑定的微信
//
// 用法（项目内）:
//   npm run notify -- "消息内容"              # 快捷发送到默认目标
//   npm run notify -- --text "消息内容"       # 同上，显式写法
//   npm run notify -- --file <文件路径>       # 发送整个文件内容（按文本，自动分段）
//   npm run notify -- --attach <文件路径>     # 作为文件附件发送（微信里显示为文件卡片）
//   npm run notify -- --list                  # 查看登录状态与已绑定的推送目标
//   npm run notify -- --to <userId> "消息"    # 指定目标发送
//
// 全局快捷方式: wxsend.cmd（本项目根目录，可复制到 PATH 里的任意目录）
//   wxsend "消息内容"
//   wxsend --list
//
// 前提: 先 npm run login:png 扫码；目标微信需给 bot 发过至少一条消息完成绑定
// （iLink 回复协议要求 context_token，只能来自对方发来的消息）。

import fs from "node:fs";
import path from "node:path";
import {
  getUploadUrl,
  MessageItemType,
  MessageState,
  MessageType,
  type ClientOptions,
  type MessageItem,
} from "weixin-ilink";
import {
  loadCredentials,
  getNotifyTarget,
  getAllContextTokens,
} from "./store.js";

// 不用 process.exit：Windows 上 libuv 会因未清理的句柄在强杀时打印断言，
// 设 exitCode 让事件循环自然排空后退出，退出码对定时任务/脚本调用友好。
function fail(msg: string): never {
  console.error(msg);
  process.exitCode = 1;
  throw new Error("__fail__");
}

type SendResp = { ret?: number; errcode?: number; errmsg?: string };

// iLink 协议是"回复制"：HTTP 200 不代表送达——服务端业务错误（如 errcode -14 会话过期）
// 会以 200 + 非零业务码返回，而 SDK 的 sendText/sendMedia 把响应体直接丢弃（返回 void），
// 会把"被拒绝"误报成"已发送"。因此这里绕过封装自己 POST 并解析响应体。
//
// 2026-12 起 sendmessage 严格校验请求头，缺失时返回误导性的 errcode -14 "session timeout"
// （poll/getConfig/sendTyping 不校验，所以只有发送失败）。以下 iLink-App-* 头与 bot_agent
// 取自官方 openclaw-weixin 2.4.10 的实现：
//   iLink-App-Id = 其 package.json 顶层 ilink_appid（"bot"）
//   iLink-App-ClientVersion = (major<<16)|(minor<<8)|patch → 2.4.10 = 132106
async function rawSendMessage(opts: ClientOptions, msg: object): Promise<SendResp> {
  const url = opts.baseUrl.replace(/\/$/, "") + "/ilink/bot/sendmessage";
  const body = JSON.stringify({
    msg,
    base_info: { channel_version: "2.4.10", bot_agent: "OpenClaw" },
  });
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.token}`,
      AuthorizationType: "ilink_bot_token",
      "iLink-App-Id": "bot",
      "iLink-App-ClientVersion": "132106",
      "X-WECHAT-UIN": Buffer.from(
        String(Math.floor(Math.random() * 0xffffffff)),
        "utf-8",
      ).toString("base64"),
    },
    body,
  });
  const text = await res.text();
  if (!res.ok) {
    fail(`sendmessage HTTP ${res.status}: ${text.substring(0, 300)}`);
  }
  try {
    return JSON.parse(text) as SendResp;
  } catch {
    return fail(`sendmessage 响应解析失败: ${text.substring(0, 300)}`);
  }
}

function checkResp(resp: SendResp, what: string): void {
  const code = resp.errcode ?? resp.ret ?? 0;
  if (code !== 0) {
    if (code === -14) {
      fail(
        "bot 登录凭证已过期（errcode -14）。请运行 npm run login:png 重新扫码，登录成功后重试本次推送。",
      );
    }
    if (code === -2) {
      fail(
        "推送令牌已失效（errcode -2 invalid arguments）。请用绑定微信给 bot 发一条任意消息刷新令牌，然后重试。（iLink 回复令牌约 1~2 周过期）",
      );
    }
    fail(`${what} 被服务端拒绝: errcode=${code} errmsg=${resp.errmsg ?? "-"}`);
  }
}

function buildMsg(target: string, token: string, itemList: MessageItem[]) {
  return {
    from_user_id: "",
    to_user_id: target,
    client_id: `ilink-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    message_type: MessageType.BOT,
    message_state: MessageState.FINISH,
    context_token: token,
    item_list: itemList,
  };
}

type Args = { text?: string; file?: string; attach?: string; to?: string; list?: boolean };

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "--text":
        out.text = argv[++i];
        break;
      case "--file":
        out.file = argv[++i];
        break;
      case "--attach":
        out.attach = argv[++i];
        break;
      case "--to":
        out.to = argv[++i];
        break;
      case "--list":
        out.list = true;
        break;
      case "--help":
      case "-h":
        out.list = true; // 复用 --list 的展示逻辑
        break;
      default:
        positional.push(a);
    }
  }
  if (positional.length > 0) {
    // Windows 下多行文本会被 shell/npm 按换行拆成多个 argv，拼回来避免内容截断
    const joined = positional.join("\n");
    out.text = out.text === undefined ? joined : `${out.text}\n${joined}`;
  }
  return out;
}

function pickTarget(args: Args, tokens: Record<string, string>): string | undefined {
  if (args.to) return args.to;
  const boundUsers = Object.keys(tokens);
  return getNotifyTarget() ?? (boundUsers.length === 1 ? boundUsers[0] : undefined);
}

function showStatus(target: string | undefined, tokens: Record<string, string>): never {
  const boundUsers = Object.keys(tokens);
  console.log("=== 微信推送 CLI 状态 ===");
  console.log(`登录凭证: ${loadCredentials() ? "已保存 ✓" : "无（先运行 npm run login:png）"}`);
  console.log(`默认推送目标: ${target ?? "(未设置)"}`);
  console.log(`已绑定的用户 (${boundUsers.length}):`);
  if (boundUsers.length === 0) {
    console.log("  (无) —— 用扫码登录的微信给 bot 发一条任意消息即可绑定");
  } else {
    for (const u of boundUsers) {
      const mark = u === target ? "  ← 默认" : "";
      console.log(`  ${u}${mark}`);
    }
  }
  console.log("\n发送示例:");
  console.log('  npm run notify -- "消息内容"');
  console.log("  npm run notify -- --file C:\\path\\to\\report.md");
  process.exitCode = boundUsers.length === 0 || !target ? 1 : 0;
  throw new Error("__fail__");
}

// file_type 服务端要求类别词（参考SDK测试用例"image"），不是扩展名
function fileCategory(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext)) return "image";
  if ([".mp4", ".mov", ".avi", ".mkv"].includes(ext)) return "video";
  if ([".mp3", ".wav", ".amr", ".silk", ".m4a"].includes(ext)) return "voice";
  return "file";
}

// 真文件附件：getUploadUrl 预签名 → PUT 上传 → sendMedia(file_item)
async function sendFileAttachment(
  opts: ClientOptions,
  target: string,
  token: string,
  filePath: string,
): Promise<string> {
  const buf = await fs.promises.readFile(filePath);
  const fileName = path.basename(filePath);

  const up = await getUploadUrl(opts, {
    file_name: fileName,
    file_type: fileCategory(fileName),
    file_size: buf.length,
  });
  if (!up.upload_url) {
    fail(`获取上传地址失败: ${up.errmsg ?? JSON.stringify(up)}`);
  }
  const put = await fetch(up.upload_url, {
    method: "PUT",
    body: new Uint8Array(buf),
    headers: { "Content-Type": "application/octet-stream" },
  });
  if (!put.ok) {
    fail(`上传文件失败: HTTP ${put.status}`);
  }
  const resp = await rawSendMessage(
    opts,
    buildMsg(target, token, [
      {
        type: MessageItemType.FILE,
        file_item: { file_name: fileName, file_size: buf.length, cdn_url: up.cdn_url },
      },
    ]),
  );
  checkResp(resp, "文件消息");
  return fileName;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const tokens = getAllContextTokens();
  const target = pickTarget(args, tokens);
  if (args.list || (!args.text && !args.file && !args.attach)) {
    showStatus(target, tokens);
  }

  let text = args.text ?? "";
  if (args.file) {
    text = fs.readFileSync(args.file, "utf-8");
  }
  if (!text.trim() && !args.attach) {
    fail("没有要发送的内容：直接跟消息文字，或用 --text / --file / --attach");
  }

  const creds = loadCredentials();
  if (!creds) {
    fail("未找到登录凭证。请先运行: npm run login:png");
  }
  if (!target) {
    const hint = Object.keys(tokens).length
      ? `已绑定多个用户: ${Object.keys(tokens).join(", ")}，请用 --to 指定`
      : "请先用扫码登录的微信给 bot 发一条消息（任意内容即可完成绑定）";
    fail(`没有推送目标。${hint}`);
  }

  const token = tokens[target];
  if (!token) {
    fail(`目标 ${target} 没有有效的 context_token，请让该微信重新给 bot 发一条消息。`);
  }

  const opts: ClientOptions = { baseUrl: creds.baseUrl, token: creds.botToken };

  const sent: string[] = [];
  if (text.trim()) {
    // 分段发送；SDK 的 sendTextChunked 会吞掉服务端业务错误码（HTTP 200 + ret/-14 依然算成功），
    // 这里直接调 sendMessage 并逐条校验响应
    const MAXLEN = 3800;
    const total = Math.ceil(text.length / MAXLEN);
    for (let i = 0; i < total; i++) {
      const chunk = text.slice(i * MAXLEN, (i + 1) * MAXLEN);
      const resp = await rawSendMessage(
        opts,
        buildMsg(target, token, [
          { type: MessageItemType.TEXT, text_item: { text: chunk } },
        ]),
      );
      checkResp(resp, `文本消息 ${i + 1}/${total}`);
    }
    sent.push(`文本 ${text.length} 字符 / ${total} 条`);
  }
  if (args.attach) {
    const name = await sendFileAttachment(opts, target, token, args.attach);
    sent.push(`附件 ${name}`);
  }
  console.log(`✅ 已推送到 ${target}（${sent.join(" + ")}）`);
}

main().catch((err) => {
  if (!(err instanceof Error && err.message === "__fail__")) {
    console.error("推送失败:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
});
