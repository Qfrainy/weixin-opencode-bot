import { createOpencode, createOpencodeClient, type OpencodeClient, type Session } from "@opencode-ai/sdk";

export type OpencodeOptions = {
  opencodeUrl: string;
  cwd?: string;
  systemPrompt?: string;
};

export type OpencodeResponse = {
  text: string;
  sessionId: string;
  durationMs: number;
};

let client: OpencodeClient | null = null;
let serverProcess: { close: () => void } | null = null;

export async function initOpencode(opts: OpencodeOptions): Promise<void> {
  if (client) {
    console.log("OpenCode 客户端已初始化");
    return;
  }

  try {
    client = createOpencodeClient({
      baseUrl: opts.opencodeUrl,
    });
    console.log(`已连接到 OpenCode 服务器: ${opts.opencodeUrl}`);
  } catch {
    console.log("未检测到运行中的 OpenCode 服务器，尝试启动嵌入式服务器...");
    try {
      const opencode = await createOpencode({
        hostname: "127.0.0.1",
        port: 4096,
      });
      client = opencode.client;
      serverProcess = opencode.server;
      console.log(`嵌入式 OpenCode 服务器已启动: ${opencode.server.url}`);
    } catch (embedErr) {
      throw new Error(`无法连接到或启动 OpenCode 服务器: ${embedErr instanceof Error ? embedErr.message : String(embedErr)}`);
    }
  }
}

export async function createSession(): Promise<Session> {
  if (!client) {
    throw new Error("OpenCode 客户端未初始化");
  }
  const result = await client.session.create({ body: {} });
  if (!result.data) {
    throw new Error(`创建会话失败: ${result.error}`);
  }
  return result.data;
}

export async function askOpencode(
  prompt: string,
  sessionId: string,
  opts: OpencodeOptions,
): Promise<OpencodeResponse> {
  if (!client) {
    throw new Error("OpenCode 客户端未初始化");
  }

  const start = Date.now();

  try {
    let targetSessionId = sessionId;

    if (!targetSessionId) {
      const session = await createSession();
      targetSessionId = session.id;
    }

    const result = await client.session.prompt({
      path: { id: targetSessionId },
      body: {
        parts: [{ type: "text", text: prompt }],
        ...(opts.systemPrompt ? { system: opts.systemPrompt } : {}),
      },
    });

    if (!result.data) {
      throw new Error(`发送消息失败: ${result.error}`);
    }

    const text = convertMarkdownToPlainText(extractTextFromParts(result.data.parts));

    return {
      text,
      sessionId: targetSessionId,
      durationMs: Date.now() - start,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes("session")) {
      throw new Error(`会话错误: ${error.message}`);
    }
    throw error;
  }
}

function extractTextFromParts(parts: Array<{ type: string; text?: string }>): string {
  const texts: string[] = [];
  for (const part of parts) {
    if (part.type === "text" && part.text) {
      texts.push(part.text);
    }
  }
  return texts.join("\n").trim() || "(OpenCode 没有返回文本内容)";
}

export function convertMarkdownToPlainText(text: string): string {
  let result = text;

  result = result.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    return `[代码${lang ? ` (${lang})` : ""}]\n${code.trim()}\n[代码结束]`;
  });

  result = result.replace(/`([^`]+)`/g, "$1");

  result = result.replace(/\*\*([^*]+)\*\*/g, "$1");
  result = result.replace(/__([^_]+)__/g, "$1");

  result = result.replace(/\*([^*]+)\*/g, "$1");
  result = result.replace(/_([^_]+)_/g, "$1");

  result = result.replace(/^### (.+)$/gm, "$1");
  result = result.replace(/^## (.+)$/gm, "$1");
  result = result.replace(/^# (.+)$/gm, "$1");

  result = result.replace(/^\s*[-*+]\s+/gm, "• ");
  result = result.replace(/^\s*(\d+)\.\s+/gm, "$1. ");

  result = result.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  result = result.replace(/^>\s+/gm, "");

  result = result.replace(/\|.+\|/g, (match) => {
    return match.replace(/\|/g, " | ");
  });

  return result;
}

export async function listSessions(): Promise<Session[]> {
  if (!client) {
    throw new Error("OpenCode 客户端未初始化");
  }
  const result = await client.session.list();
  if (!result.data) {
    throw new Error(`获取会话列表失败: ${result.error}`);
  }
  return result.data;
}

export async function getSession(sessionId: string): Promise<Session> {
  if (!client) {
    throw new Error("OpenCode 客户端未初始化");
  }
  const result = await client.session.get({ path: { id: sessionId } });
  if (!result.data) {
    throw new Error(`获取会话失败: ${result.error}`);
  }
  return result.data;
}

export async function deleteSession(sessionId: string): Promise<boolean> {
  if (!client) {
    throw new Error("OpenCode 客户端未初始化");
  }
  const result = await client.session.delete({ path: { id: sessionId } });
  if (result.data === undefined) {
    throw new Error(`删除会话失败: ${result.error}`);
  }
  return result.data;
}

export async function abortSession(sessionId: string): Promise<boolean> {
  if (!client) {
    throw new Error("OpenCode 客户端未初始化");
  }
  const result = await client.session.abort({ path: { id: sessionId } });
  if (result.data === undefined) {
    throw new Error(`中止会话失败: ${result.error}`);
  }
  return result.data;
}

export async function shutdown(): Promise<void> {
  if (serverProcess) {
    serverProcess.close();
    serverProcess = null;
  }
  client = null;
}

export function isClientReady(): boolean {
  return client !== null;
}
