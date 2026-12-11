import {
  ILinkClient,
  MessageType,
  MessageItemType,
  type WeixinMessage,
} from "weixin-ilink";
import {
  loadCredentials,
  loadConfig,
  loadSyncBuf,
  saveSyncBuf,
  loadContextTokens,
  getContextToken,
  setContextToken,
  setNotifyTarget,
  loadSessionIds,
  getSessionId,
  setSessionId,
  clearSessionId,
} from "./store.js";
import { askOpencode, initOpencode, shutdown } from "./opencode/handler.js";

const SESSION_EXPIRED_ERRCODE = -14;
const SESSION_PAUSE_MS = 60 * 60 * 1000;
const RESET_COMMANDS = new Set(["新对话", "/reset", "/clear", "重置会话"]);

function extractText(msg: WeixinMessage): string {
  if (!msg.item_list?.length) return "";
  for (const item of msg.item_list) {
    if (item.type === MessageItemType.TEXT && item.text_item?.text) {
      const ref = item.ref_msg;
      if (ref?.title) {
        return `[引用: ${ref.title}]\n${item.text_item.text}`;
      }
      return item.text_item.text;
    }
    if (item.type === MessageItemType.VOICE && item.voice_item?.text) {
      return item.voice_item.text;
    }
  }
  return "";
}

async function handleMessage(
  client: ILinkClient,
  msg: WeixinMessage,
  multiTurn: boolean,
): Promise<void> {
  if (msg.message_type !== MessageType.USER) return;

  const fromUser = msg.from_user_id;
  if (!fromUser) return;

  const text = extractText(msg);
  if (!text) {
    console.log(`  [skip] 非文本消息 from ${fromUser}`);
    return;
  }

  if (msg.context_token) {
    setContextToken(fromUser, msg.context_token);
    // 最后发信人作为主动推送的默认目标（周报/通知用）
    setNotifyTarget(fromUser);
  }
  const contextToken = msg.context_token || getContextToken(fromUser);
  if (!contextToken) {
    console.error(`  [error] 没有 context_token for ${fromUser}`);
    return;
  }

  console.log(`\n📩 收到消息 from ${fromUser}: ${text.substring(0, 80)}${text.length > 80 ? "..." : ""}`);

  if (multiTurn && RESET_COMMANDS.has(text.trim())) {
    clearSessionId(fromUser);
    await client.sendText(fromUser, "已开始新对话", contextToken);
    console.log(`  🔄 已重置 ${fromUser} 的会话`);
    return;
  }

  client.sendTyping(fromUser, contextToken).catch(() => {});

  const config = loadConfig();
  const sessionId = multiTurn ? getSessionId(fromUser) : undefined;

  try {
    console.log(`  🤖 正在调用 OpenCode...`);
    const response = await askOpencode(text, sessionId || "", {
      opencodeUrl: config.opencodeUrl,
      cwd: config.cwd,
      systemPrompt: config.systemPrompt,
    });
    console.log(`  ✅ OpenCode 响应完成 (${(response.durationMs / 1000).toFixed(1)}s)`);

    if (multiTurn && response.sessionId) {
      setSessionId(fromUser, response.sessionId);
    }

    const chunks = await client.sendTextChunked(fromUser, response.text, contextToken);
    console.log(`  📤 已发送回复 (${response.text.length} chars, ${chunks} 条消息)`);
  } catch (err) {
    console.error(`  ❌ 处理失败:`, err);
    const errMsg = err instanceof Error ? err.message : String(err);
    const opencodeDown =
      errMsg.includes("ECONNREFUSED") ||
      errMsg.includes("fetch failed") ||
      errMsg.includes("未初始化") ||
      errMsg.includes("无法连接到或启动 OpenCode");
    if (multiTurn && !opencodeDown) {
      clearSessionId(fromUser);
    }
    await client.sendText(
      fromUser,
      opencodeDown
        ? "已记录你的消息（OpenCode 未启动，AI 对话暂不可用；消息绑定与通知推送不受影响）"
        : `处理消息时出错: ${errMsg}`,
      contextToken,
    ).catch(() => {});
  }
}

async function main() {
  const creds = loadCredentials();
  if (!creds) {
    console.error("未找到登录凭证。请先运行: npm run login");
    process.exit(1);
  }

  const config = loadConfig();

  console.log("=== 初始化 OpenCode 客户端 ===");
  try {
    await initOpencode({
      opencodeUrl: config.opencodeUrl,
      cwd: config.cwd,
      systemPrompt: config.systemPrompt,
    });
  } catch (err) {
    // OpenCode 不可用时 bot 仍可运行：消息绑定与主动推送不依赖 OpenCode
    console.warn(
      "⚠️  OpenCode 初始化失败，AI 对话功能不可用（消息绑定/推送不受影响）:",
      err instanceof Error ? err.message : err,
    );
  }

  const client = new ILinkClient({
    baseUrl: creds.baseUrl,
    token: creds.botToken,
  });
  client.cursor = loadSyncBuf();

  console.log("=== 微信 OpenCode Bot 已启动 ===");
  console.log(`账号: ${creds.accountId}`);
  console.log(`OpenCode URL: ${config.opencodeUrl}`);
  console.log(`工作目录: ${config.cwd}`);
  console.log(`多轮对话: ${config.multiTurn ? "开启" : "关闭"}`);
  if (config.systemPrompt) console.log(`系统提示: ${config.systemPrompt.substring(0, 60)}...`);
  console.log("等待消息中...\n");

  loadContextTokens();
  loadSessionIds();

  const shutdownBot = async () => {
    console.log("\n\n正在关闭...");
    await shutdown();
    process.exit(0);
  };

  process.on("SIGINT", shutdownBot);
  process.on("SIGTERM", shutdownBot);

  let consecutiveFailures = 0;

  while (true) {
    try {
      const resp = await client.poll();

      if ((resp.ret && resp.ret !== 0) || (resp.errcode && resp.errcode !== 0)) {
        if (resp.errcode === SESSION_EXPIRED_ERRCODE || resp.ret === SESSION_EXPIRED_ERRCODE) {
          console.error(`⚠️  Session 过期，暂停 1 小时后重试...`);
          console.error("   提示：可能需要重新登录 (npm run login)");
          await sleep(SESSION_PAUSE_MS);
          continue;
        }

        consecutiveFailures++;
        console.error(
          `getUpdates 错误: ret=${resp.ret} errcode=${resp.errcode} (${consecutiveFailures}/3)`,
        );
        if (consecutiveFailures >= 3) {
          console.error("连续失败 3 次，等待 30 秒...");
          consecutiveFailures = 0;
          await sleep(30_000);
        } else {
          await sleep(2_000);
        }
        continue;
      }

      consecutiveFailures = 0;
      saveSyncBuf(client.cursor);

      const msgs = resp.msgs ?? [];
      for (const msg of msgs) {
        await handleMessage(client, msg, config.multiTurn);
      }
    } catch (err) {
      consecutiveFailures++;
      console.error(`Poll 异常 (${consecutiveFailures}/3):`, err instanceof Error ? err.message : err);
      if (consecutiveFailures >= 3) {
        consecutiveFailures = 0;
        await sleep(30_000);
      } else {
        await sleep(2_000);
      }
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((err) => {
  console.error("启动失败:", err);
  process.exit(1);
});
