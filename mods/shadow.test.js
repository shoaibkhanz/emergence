import { test, expect } from "bun:test";
import { readdirSync, readFileSync, existsSync } from "node:fs";

// A mod's view is one class, and its other files may add methods to it (pr-review's *-view.js), so they're read as one
// with main.js. A file with a class of its own (agent-graph's detail.js) isn't part of the view: it's read by itself.
function classes(mod) {
  const dir = new URL(`./${mod}/`, import.meta.url), read = (f) => readFileSync(new URL(f, dir), "utf8");
  const others = readdirSync(dir).filter((f) => f.endsWith(".js") && !f.endsWith(".test.js") && f !== "main.js").map(read);
  const own = (src) => /^(?:export )?class /m.test(src);
  return [[read("main.js"), ...others.filter((src) => !own(src))].join("\n"), ...others.filter(own)];
}

// `this.x = …` on an instance hides a method x() of its class, in whichever file it is. spaces-plus kept its drawn
// spaces in this.shown, so on_size_change's this.shown(size) called a Set and threw: Spaces never shared spaces.h.
test("no class of a mod assigns a field named like one of its methods, in any of its files", () => {
  const clashes = [];
  for (const mod of readdirSync(new URL(".", import.meta.url))) {
    if (!existsSync(new URL(`./${mod}/main.js`, import.meta.url))) continue;
    if (existsSync(new URL(`./${mod}/SOURCE.md`, import.meta.url))) continue; // copied from elsewhere (a bundle of many classes, which this check can't tell apart)
    for (const src of classes(mod)) {
      const methods = new Set([...src.matchAll(/^ {2}(?:async\s*)?(?:#)?([A-Za-z_]\w*)\s*\([^)]*\)\s*\{/gm)].map((m) => m[1]));
      for (const [, name] of src.matchAll(/this\.([A-Za-z_]\w*)\s*(?:=(?!=)|\?\?=|\|\|=)/g)) if (methods.has(name)) clashes.push(`${mod}: ${name}`);
    }
  }
  expect([...new Set(clashes)]).toEqual([]);
});
