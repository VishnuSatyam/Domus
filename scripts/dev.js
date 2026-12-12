const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const backendEntry = path.join(root, "backend", "app.js");
const viteEntry = path.join(root, "frontend", "node_modules", "vite", "bin", "vite.js");

for (const entry of [backendEntry, viteEntry]) {
  if (!fs.existsSync(entry)) {
    console.error(`Missing development entry: ${entry}. Run npm run setup first.`);
    process.exit(1);
  }
}

const children = [];
let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill(signal);
  }
}

function monitor(child) {
  child.on("error", (error) => {
    console.error(`Unable to start a development process: ${error.message}`);
    process.exitCode = 1;
    stop("SIGTERM");
  });
  child.on("exit", (code) => {
    if (!stopping) {
      process.exitCode = code || 1;
      stop("SIGTERM");
    }
  });
}

function backendIsReady() {
  return new Promise((resolve) => {
    const request = http.get("http://127.0.0.1:8080/health", (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.setTimeout(1000, () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

async function startFrontendWhenBackendIsReady(backend) {
  const deadline = Date.now() + 30000;
  while (!stopping && backend.exitCode === null && Date.now() < deadline) {
    if (await backendIsReady()) {
      const frontend = spawn(process.execPath, [viteEntry, "--host", "127.0.0.1"], {
        cwd: path.join(root, "frontend"),
        stdio: "inherit",
      });
      children.push(frontend);
      monitor(frontend);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!stopping) {
    console.error("Express did not become ready on port 8080 within 30 seconds.");
    process.exitCode = 1;
    stop("SIGTERM");
  }
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

const backend = spawn(process.execPath, ["--watch", backendEntry], {
  cwd: path.join(root, "backend"),
  stdio: "inherit",
});
children.push(backend);
monitor(backend);
startFrontendWhenBackendIsReady(backend).catch((error) => {
  console.error(`Unable to start Vite: ${error.message}`);
  process.exitCode = 1;
  stop("SIGTERM");
});
