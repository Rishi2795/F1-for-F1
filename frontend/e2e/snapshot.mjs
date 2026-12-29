/** Unpacks the published data of one fixed commit into .e2e-data. The browser tests name real races and drivers, so they run on data
 *  that never changes; the current data has its own check (`npm run e2e:live`). */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const COMMIT = "306f1efb1c43d4e48a6306dcc16a4cdbc29165f0"; // 2026 season, 21 of 23 races run
const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = resolve(frontend, ".e2e-data", COMMIT.slice(0, 12));

if (!existsSync(target)) {
  const git = (...args) => execFileSync("git", args, { cwd: resolve(frontend, ".."), maxBuffer: 1 << 29 });
  const tmp = `${target}.${process.pid}`;
  mkdirSync(tmp, { recursive: true });
  try {
    const tar = git("archive", "--format=tar", `${COMMIT}:backend/data/published`);
    execFileSync("tar", ["-xf", "-", "-C", tmp], { input: tar });
    renameSync(tmp, target);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
