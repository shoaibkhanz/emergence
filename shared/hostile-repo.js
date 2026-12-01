// For tests: runs a mod's real code in hostile_repo.py's clone (a kit/ folder that its committed files also make a Git
// folder), with real Git, its own HOME, no Git settings or variables from outside, and nothing but file://.
import { mkdtempSync, realpathSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

const OPTION = ["-c", "safe.bareRepository=explicit"];
const run = (argv, cwd, env) => {
  const r = Bun.spawnSync(argv, { cwd, env, stdin: "ignore", timeout: 20000 });
  return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
};
const subcommand = (args) => {
  let at = 0;
  while (args[at].startsWith("-")) at += ["-c", "-C"].includes(args[at]) ? 2 : 1;
  return args[at];
};

// Runs use(kit, exec), exec standing in for Herdr's, in a new clone -> the Git commands that ran one of kit's programs.
// unprotected: with OPTION taken out, to see that they would. ssh: the download is an sshCommand. Any program but git (and test -d) isn't installed.
export async function programsRun(use, unprotected = false, ssh = false) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hostile-repo-")));
  try {
    const made = run(["python3", "-B", join(import.meta.dir, "hostile_repo.py"), root, ...(ssh ? ["ssh"] : [])], root, { PATH: process.env.PATH, HOME: root });
    if (made.code !== 0) throw new Error(made.stderr);
    const kit = made.stdout.trim(), log = join(root, "ran"), hits = [];
    const env = { PATH: process.env.PATH, HOME: join(root, "home"), GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
    const ran = () => (existsSync(log) ? readFileSync(log, "utf8").length : 0);
    const exec = async (cmd, args, { cwd } = {}) => {
      if (cmd === "test") return { code: 0, stdout: "", stderr: "" };
      if (cmd !== "git") return { code: 127, stdout: "", stderr: `${cmd}: not found` };
      const at = args.includes("-C") ? args[args.indexOf("-C") + 1] : cwd;
      if (!realpathSync(at).startsWith(root + sep)) throw new Error(`outside the test folder: ${at}`);
      if (args.includes("remove")) {
        const gone = realpathSync(args.at(-1));
        console.log(`removes the test's own worktree ${gone}`);
        if (!gone.startsWith(root + sep)) throw new Error(`outside the test folder: ${gone}`);
      }
      const before = ran(), r = run(["git", ...(unprotected ? args.filter((a) => !OPTION.includes(a)) : args)], at, env);
      if (ran() > before) hits.push(subcommand(args));
      return r;
    };
    await use(kit, exec);
    return hits;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
