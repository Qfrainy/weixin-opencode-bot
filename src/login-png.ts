// PNG版扫码登录：二维码渲染成图片自动弹出（不依赖终端显示）
// 用法: npm run login:png

import { spawn } from "node:child_process";
import fs from "node:fs";
import QRCode from "qrcode";
import { loginWithQR } from "weixin-ilink";
import { saveCredentials } from "./store.js";

const QR_PATH = "login-qr.png";

function openImage(p: string) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", p], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("open", [p], { detached: true, stdio: "ignore" }).unref();
  }
}

async function main() {
  console.log("=== 微信扫码登录（PNG模式）===\n");

  const result = await loginWithQR({
    onQRCode: (url) => {
      QRCode.toFile(QR_PATH, url, { width: 360, margin: 2 })
        .then(() => {
          openImage(QR_PATH);
          console.log(`二维码已保存并打开: ${fs.realpathSync(QR_PATH)}`);
          console.log(`如图片未弹出，请手动打开该文件，或浏览器访问: ${url}\n`);
          console.log("请用微信扫码并在手机上确认...");
        })
        .catch((e: unknown) => {
          console.error("二维码渲染失败:", e);
          console.log(`请在浏览器打开: ${url}`);
        });
    },
    onStatusChange: (status) => {
      if (status === "scanned") console.log("\n已扫码，请在微信上确认...");
      if (status === "refreshing") console.log("\n二维码已过期，正在刷新（新二维码会自动弹出）...");
    },
  });

  saveCredentials(result);
  console.log("\n✅ 微信连接成功！");
  console.log(`账号 ID: ${result.accountId}`);
  if (result.userId) console.log(`用户 ID: ${result.userId}`);
  fs.existsSync(QR_PATH) && fs.unlinkSync(QR_PATH);
  console.log("\n下一步: 启动 bot 并绑定推送 (npm start)");
}

main().catch((err) => {
  console.error("登录失败:", err.message);
  process.exitCode = 1;
});
