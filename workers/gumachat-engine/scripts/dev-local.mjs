// Local run of the engine in Cloudflare's runtime (wrangler dev) against the database in the repo's .env.
// Never prints the URL. Hyperdrive's local stand-in reads CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
const line = readFileSync(envFile, "utf8").split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
if (!line) { console.error("No DATABASE_URL in .env"); process.exit(1); }
const url = line.slice("DATABASE_URL=".length).trim().replace(/^"|"$/g, "").replace(/([?&])channel_binding=[^&]*&?/, "$1").replace(/[?&]$/, "");
const port = process.env.PORT ?? "8787";
const child = spawn("npx", ["wrangler", "dev", "--port", port, "--ip", "127.0.0.1", ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  stdio: "inherit",
  shell: true,
  env: { ...process.env, CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: url },
});
child.on("exit", (code) => process.exit(code ?? 0));
