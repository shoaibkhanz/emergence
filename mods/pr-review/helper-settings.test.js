// The real-Git helpers' own settings (changes-setup.js, hostile-setup.js). No repo is made here, and nothing is
// committed: only `git config --get`.
import { test, expect } from "bun:test";
import { realGit } from "./changes-setup.js";
import { hostile } from "./hostile-setup.js";

test("Git started by either helper never starts background maintenance: each HOME's config turns it off", () => {
  const real = realGit();
  try {
    const { person } = hostile(real);
    const get = (who, key) => real.run(real.home, ["config", "--get", key], who).stdout.trim();
    for (const who of [real.home, person]) expect([get(who, "maintenance.auto"), get(who, "gc.auto")]).toEqual(["false", "0"]);
  } finally {
    real.remove();
  }
});
