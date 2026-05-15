import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import fetch from "node-fetch";
import { createRequire } from "module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopRoot, "..");

function loadDotEnv(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, "utf-8");
    const env = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      const value = trimmed.slice(idx + 1).trim();
      if (!key) continue;
      env[key] = value;
    }
    return env;
  } catch {
    return {};
  }
}

const baseEnv = {
  ...process.env,
  ...loadDotEnv(path.join(desktopRoot, ".env")),
};

const require = createRequire(import.meta.url);
const electronBinary = require("electron");

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

function spawnProcess(label, cwd, args, extraEnv = {}) {
  const child = spawn(args[0], args.slice(1), {
    cwd,
    env: { ...baseEnv, ...extraEnv },
    stdio: "inherit",
    shell: false,
  });

  child.on("exit", (code) => {
    if (code && code !== 0) {
      process.exitCode = code;
    }
  });

  return child;
}

async function waitFor(url, { timeoutMs = 120000, intervalMs = 750 } = {}) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const res = await fetch(url, { method: "GET" });
      if (res.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const children = [];
function shutdown() {
  for (const child of children) {
    if (child && !child.killed) child.kill();
  }
}

process.on("SIGINT", () => {
  shutdown();
  process.exit(130);
});
process.on("SIGTERM", () => {
  shutdown();
  process.exit(143);
});
process.on("exit", shutdown);

children.push(
  spawnProcess(
    "backend",
    path.join(repoRoot, "backend"),
    [npmCmd, "run", "dev"],
    { PORT: process.env.AI_EDITOR_BACKEND_PORT || "3001" },
  ),
);

children.push(
  spawnProcess(
    "frontend",
    path.join(repoRoot, "frontend"),
    [npmCmd, "run", "dev"],
    { NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001" },
  ),
);

await waitFor("http://localhost:3001/health");
await waitFor("http://localhost:3000");

children.push(
  spawnProcess(
    "electron",
    desktopRoot,
    [electronBinary, "."],
    { AI_EDITOR_UI_URL: process.env.AI_EDITOR_UI_URL || "http://localhost:3000" },
  ),
);
