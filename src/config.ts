import { loadConfig, saveConfig } from "./store.js";

function printConfig() {
  const config = loadConfig();
  console.log("\n=== 当前配置 ===");
  console.log(`OpenCode URL (--opencode-url):     ${config.opencodeUrl}`);
  console.log(`工作目录 (--cwd):                  ${config.cwd}`);
  console.log(`系统提示 (--system-prompt):        ${config.systemPrompt || "(无)"}`);
  console.log(`多轮对话 (--multi-turn):           ${config.multiTurn ? "开启" : "关闭"}`);
  console.log();
}

function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    printConfig();
    return;
  }

  let hasChanges = false;
  const updates: Record<string, unknown> = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const next = args[i + 1];

    switch (arg) {
      case "--opencode-url":
        if (!next) {
          console.error("--opencode-url 需要参数");
          process.exit(1);
        }
        updates.opencodeUrl = next;
        i++;
        hasChanges = true;
        break;
      case "--cwd":
        if (!next) {
          console.error("--cwd 需要参数");
          process.exit(1);
        }
        updates.cwd = next;
        i++;
        hasChanges = true;
        break;
      case "--system-prompt":
        if (!next) {
          console.error("--system-prompt 需要参数");
          process.exit(1);
        }
        updates.systemPrompt = next;
        i++;
        hasChanges = true;
        break;
      case "--multi-turn":
        if (!next || (next !== "true" && next !== "false")) {
          console.error("--multi-turn 需要参数 (true/false)");
          process.exit(1);
        }
        updates.multiTurn = next === "true";
        i++;
        hasChanges = true;
        break;
      default:
        console.error(`未知参数: ${arg}`);
        console.log("\n可用参数:");
        console.log("  --opencode-url <url>    OpenCode 服务器地址");
        console.log("  --cwd <path>            工作目录");
        console.log("  --system-prompt <text> 系统提示词");
        console.log("  --multi-turn <bool>    开启/关闭多轮对话");
        process.exit(1);
    }
  }

  if (hasChanges) {
    saveConfig(updates);
    printConfig();
  }
}

main();
