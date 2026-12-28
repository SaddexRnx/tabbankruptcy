// Packs both builds into the zips people download. Needs the `zip` command.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { resolve } from "node:path";

for (const [dir, name] of [["dist", "chromium"], ["dist-firefox", "firefox"]]) {
  const out = resolve(`../public/tab-bankruptcy-${name}.zip`);
  rmSync(out, { force: true });
  const run = spawnSync("zip", ["-rqX", out, "."], { cwd: dir, stdio: "inherit" });
  if (run.status !== 0) process.exit(1);
}
