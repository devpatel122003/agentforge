/**
 * Starts throwaway local Gitea instances (https://gitea.com, MIT licence) for the open-source
 * benchmark. Each instance gets its own temp directory, SQLite database, port on 127.0.0.1 and an
 * admin account; nothing is shared between versions and everything is deleted on close.
 *
 * Binaries are downloaded once from dl.gitea.com into ~/.cache/agentforge/gitea and checked
 * against the published SHA-256. Gitea refuses to run as root, so under root it runs as the
 * unprivileged "agentforge" user (created if missing).
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

export interface Gitea {
  version: string;
  origin: string;
  user: string;
  password: string;
  /** Authenticated JSON API call (basic auth as the admin user). */
  api<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
  close(): Promise<void>;
}

const cache = join(homedir(), ".cache", "agentforge", "gitea");

async function download(version: string): Promise<string> {
  mkdirSync(cache, { recursive: true });
  const name = `gitea-${version}-linux-amd64`;
  const bin = join(cache, name);
  const base = `https://dl.gitea.com/gitea/${version}/${name}`;
  if (!existsSync(bin)) {
    const res = await fetch(base);
    if (!res.ok) throw new Error(`download ${base}: http ${res.status}`);
    writeFileSync(bin, Buffer.from(await res.arrayBuffer()));
  }
  const want = (await (await fetch(base + ".sha256")).text()).trim().split(/\s+/)[0];
  const got = createHash("sha256").update(readFileSync(bin)).digest("hex");
  if (want !== got) {
    rmSync(bin);
    throw new Error(`checksum mismatch for ${name}`);
  }
  chmodSync(bin, 0o755);
  return bin;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
    s.on("error", reject);
  });

const runAs = (): { uid: number; gid: number } | undefined => {
  if (process.getuid?.() !== 0) return undefined;
  try {
    execFileSync("id", ["-u", "agentforge"], { stdio: "ignore" });
  } catch {
    execFileSync("useradd", ["--system", "--no-create-home", "--shell", "/usr/sbin/nologin", "agentforge"]);
  }
  const uid = Number(execFileSync("id", ["-u", "agentforge"]).toString());
  const gid = Number(execFileSync("id", ["-g", "agentforge"]).toString());
  return { uid, gid };
};

export async function startGitea(version: string): Promise<Gitea> {
  const bin = await download(version);
  const dir = mkdtempSync(join(tmpdir(), `agentforge-gitea-${version}-`));
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const user = "dev";
  const password = "local-" + randomBytes(9).toString("base64url");
  const ini = join(dir, "app.ini");
  writeFileSync(
    ini,
    `APP_NAME = Gitea
RUN_MODE = prod
WORK_PATH = ${dir}

[server]
PROTOCOL = http
HTTP_ADDR = 127.0.0.1
HTTP_PORT = ${port}
ROOT_URL = ${origin}/
DISABLE_SSH = true
OFFLINE_MODE = true
LFS_START_SERVER = false

[database]
DB_TYPE = sqlite3
PATH = ${dir}/gitea.db

[repository]
ROOT = ${dir}/repos

[security]
INSTALL_LOCK = true
SECRET_KEY = ${randomBytes(24).toString("hex")}
INTERNAL_TOKEN = ${randomBytes(48).toString("base64url")}
PASSWORD_COMPLEXITY = off
MIN_PASSWORD_LENGTH = 8

[service]
DISABLE_REGISTRATION = true
REQUIRE_SIGNIN_VIEW = false
ENABLE_NOTIFY_MAIL = false

[mailer]
ENABLED = false

[oauth2]
ENABLED = false

[session]
PROVIDER = memory

[cache]
ADAPTER = memory

[queue]
TYPE = channel

[indexer]
ISSUE_INDEXER_TYPE = db
REPO_INDEXER_ENABLED = false

[cron]
ENABLED = false

[other]
SHOW_FOOTER_VERSION = false

[log]
MODE = console
LEVEL = Error
`,
  );
  // The binary is copied into the instance directory so the unprivileged user can run it.
  const exe = join(dir, "gitea");
  try {
    linkSync(bin, exe);
  } catch {
    copyFileSync(bin, exe);
    chmodSync(exe, 0o755);
  }
  const ids = runAs();
  if (ids) execFileSync("chown", ["-R", `${ids.uid}:${ids.gid}`, dir]);
  const env = { ...process.env, GITEA_WORK_DIR: dir, HOME: dir, USER: ids ? "agentforge" : process.env.USER };
  const opts = { env, cwd: dir, ...(ids ?? {}) };
  const run = (args: string[]) => execFileSync(exe, [...args, "--config", ini], { ...opts, stdio: "pipe" });
  run(["migrate"]);
  run([
    "admin",
    "user",
    "create",
    "--username",
    user,
    "--password",
    password,
    "--email",
    "dev@example.invalid",
    "--admin",
    "--must-change-password=false",
  ]);
  const proc: ChildProcess = spawn(exe, ["web", "--config", ini], { ...opts, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  proc.stderr?.on("data", (d) => (stderr = (stderr + d).slice(-4000)));
  const auth = "Basic " + Buffer.from(`${user}:${password}`).toString("base64");
  const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetch(origin + "/api/v1" + path, {
      method,
      headers: { authorization: auth, "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: http ${res.status} ${text.slice(0, 200)}`);
    return (text ? JSON.parse(text) : undefined) as T;
  };
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      const r = await fetch(origin + "/api/v1/version");
      if (r.ok) break;
    } catch {
      /* not up yet */
    }
    if (proc.exitCode !== null || Date.now() > deadline) {
      proc.kill();
      throw new Error(`gitea ${version} did not start: ${stderr}`);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return {
    version,
    origin,
    user,
    password,
    api,
    async close() {
      proc.kill("SIGTERM");
      await new Promise((r) => (proc.exitCode !== null ? r(undefined) : proc.once("exit", r)));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
