// Local run of the engine in Cloudflare's runtime (wrangler dev) against a TEST database.
// From slice 3 the engine writes (it saves buyer messages), so it never falls back to the repo's .env,
// whose DATABASE_URL is production. Put a Neon test branch's URL in .dev.vars (gitignored):
//   ENGINE_LOCAL_DATABASE_URL=postgresql://...
// Never prints the URL. Hyperdrive's local stand-in reads CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE.
import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const varsFile = fileURLToPath(new URL("../.dev.vars", import.meta.url));
const line = existsSync(varsFile) ? readFileSync(varsFile, "utf8").split(/\r?\n/).find((l) => l.startsWith("ENGINE_LOCAL_DATABASE_URL=")) : undefined;
if (!line) {
  console.error("Set ENGINE_LOCAL_DATABASE_URL in workers/gumachat-engine/.dev.vars to a test database (a Neon branch). The repo's .env is production and is not used.");
  process.exit(1);
}
const url = line.slice("ENGINE_LOCAL_DATABASE_URL=".length).trim().replace(/^"|"$/g, "").replace(/([?&])channel_binding=[^&]*&?/, "$1").replace(/[?&]$/, "");
const port = process.env.PORT ?? "8787";
const child = spawn("npx", ["wrangler", "dev", "--port", port, "--ip", "127.0.0.1", ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  stdio: "inherit",
  shell: true,
  env: { ...process.env, CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: url },
});
child.on("exit", (code) => process.exit(code ?? 0));
