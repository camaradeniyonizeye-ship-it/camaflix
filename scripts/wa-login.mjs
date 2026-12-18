#!/usr/bin/env node
/* scripts/wa-login.mjs — ONE-TIME local setup for the WhatsApp Web autopost.

   Opens a real Chromium window on your PC with a persistent profile in
   ./wa-session. You scan the QR once and open the Camaflix Films channel
   once; afterwards the profile is zipped to wa-session.zip, ready to be
   uploaded to a PRIVATE release tagged `wa-session` so GitHub Actions can
   bootstrap from it.

   Run:
     npm i
     npx playwright install chromium
     node scripts/wa-login.mjs

   After closing the browser:
     Windows PowerShell:
       Compress-Archive -Path .\\wa-session -DestinationPath wa-session.zip -Force
       gh release create wa-session wa-session.zip --title "WhatsApp Web session" --notes "bootstrap"
     (or upload wa-session.zip by hand: repo -> Releases -> Draft new release ->
      tag `wa-session` -> attach wa-session.zip)
     THEN DELETE ./wa-session and wa-session.zip locally — they contain your
     session keys and must never be committed.
*/

import fs from "node:fs";
import { execSync } from "node:child_process";
import { chromium } from "playwright";

const SESSION_DIR = "./wa-session";

if (fs.existsSync(SESSION_DIR)) {
  fs.rmSync(SESSION_DIR, { recursive: true, force: true });
}

const context = await chromium.launchPersistentContext(SESSION_DIR, {
  headless: false,
});
const page = context.pages()[0] || (await context.newPage());
await page.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded" });

console.log("\n1. Scan the QR code with your phone (WhatsApp > Linked devices).");
console.log("2. Open your Camaflix Films channel once so it sits under Channels.");
console.log("3. When you can see the channel in the left sidebar, close this browser window.\n");

await new Promise((resolve) => context.on("close", resolve));

console.log("Session saved to ./wa-session — zipping...");
try {
  if (process.platform === "win32") {
    execSync("powershell -Command \"Compress-Archive -Path .\\\\wa-session -DestinationPath wa-session.zip -Force\"", { stdio: "inherit" });
  } else {
    execSync(
      `zip -qr wa-session.zip wa-session ` +
        `-x "*/Cache/*" -x "*/Code Cache/*" -x "*/GPUCache/*" ` +
        `-x "*/DawnCache/*" -x "*/GrShaderCache/*" -x "*/ShaderCache/*" ` +
        `-x "*/Crashpad/*" -x "*/Service Worker/CacheStorage/*" -x "*/Service Worker/ScriptCache/*"`,
      { stdio: "inherit" }
    );
  }
  console.log("\nDone: wa-session.zip is ready.");
  console.log("Upload it to a PRIVATE release tagged `wa-session` (see header of this file),");
  console.log("then DELETE ./wa-session and wa-session.zip locally.");
} catch (e) {
  console.error("\nCould not zip automatically:", e.message);
  console.error("Zip ./wa-session by hand (Compress-Archive or zip) and upload wa-session.zip");
  console.error("to a private release tagged `wa-session`.");
}
