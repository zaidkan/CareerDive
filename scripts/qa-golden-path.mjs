import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const web = process.env.WEB_ORIGIN ?? "http://localhost:5173";
const api = process.env.API_ORIGIN ?? "http://localhost:3001";
const webUrl = new URL(web);
const apiUrl = new URL(api);
const windows = process.platform === "win32";

function spawnPnpm(args, options) {
  return windows
    ? spawn("cmd.exe", ["/d", "/c", "pnpm.cmd", ...args], options)
    : spawn("pnpm", args, options);
}

async function healthy(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

function waitForExit(child) {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

const webReady = await healthy(web);
const apiReady = await healthy(`${api}/health`);
if (webReady || apiReady) {
  console.error(`Dev ports already in use: web=${webReady}, API=${apiReady}. Free ports 5173/3001, then retry.`);
  process.exit(1);
}

const servers = [];
let serverError;
function startServer(args, env) {
  const child = spawnPnpm(args, { detached: true, stdio: "inherit", env });
  child.once("error", (error) => { serverError ??= error; });
  servers.push(child);
}

try {
  if (windows && !/^[a-z\d.:[\]-]+$/i.test(webUrl.hostname)) {
    throw new Error("WEB_ORIGIN must use a hostname or IP address");
  }
  startServer(["--filter", "@sim/web", "exec", "vite", "--host", webUrl.hostname, "--port", webUrl.port || "5173", "--strictPort"], {
    ...process.env, VITE_SERVER_URL: api,
  });
  startServer(["--filter", "@sim/server", "exec", "tsx", "src/main.ts"], {
    ...process.env, PORT: apiUrl.port || "3001",
  });
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (serverError) throw serverError;
    if (await healthy(web) && await healthy(`${api}/health`)) break;
    if (servers.some((server) => server.exitCode !== null) || attempt === 119) {
      throw new Error("Dev stack did not become healthy within 120 seconds");
    }
    await delay(1000);
  }
  const test = spawnPnpm(["exec", "playwright", "test"], { stdio: "inherit" });
  process.exitCode = await waitForExit(test);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  for (const server of servers) {
    if (!server.pid) continue;
    if (windows) {
      if (server.exitCode === null) {
        const stopped = spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"]);
        if (stopped.status !== 0 && server.exitCode === null) {
          console.error(stopped.error ?? stopped.stderr?.toString().trim() ?? "Could not stop dev server");
          process.exitCode = 1;
        }
      }
      continue;
    }
    try { process.kill(-server.pid, "SIGTERM"); }
    catch (error) { if (error.code !== "ESRCH") console.error(error); }
  }
}
