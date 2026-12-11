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
import { ILinkClient, MessageItemType } from "weixin-ilink";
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
  client: ILinkClient,
  target: string,
  token: string,
  filePath: string,
): Promise<string> {
  const buf = await fs.promises.readFile(filePath);
  const fileName = path.basename(filePath);

  const resp = await client.getUploadUrl({
    file_name: fileName,
    file_type: fileCategory(fileName),
    file_size: buf.length,
  });
  if (!resp.upload_url) {
    fail(`获取上传地址失败: ${resp.errmsg ?? JSON.stringify(resp)}`);
  }
  const put = await fetch(resp.upload_url, {
    method: "PUT",
    body: new Uint8Array(buf),
    headers: { "Content-Type": "application/octet-stream" },
  });
  if (!put.ok) {
    fail(`上传文件失败: HTTP ${put.status}`);
  }
  await client.sendMedia(target, {
    type: MessageItemType.FILE,
    file_item: { file_name: fileName, file_size: buf.length, cdn_url: resp.cdn_url },
  }, token);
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

  const client = new ILinkClient({ baseUrl: creds.baseUrl, token: creds.botToken });

  const sent: string[] = [];
  if (text.trim()) {
    const chunks = await client.sendTextChunked(target, text, token);
    sent.push(`文本 ${text.length} 字符 / ${chunks} 条`);
  }
  if (args.attach) {
    const name = await sendFileAttachment(client, target, token, args.attach);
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
