import { expect, test } from "bun:test";
import { linkIn, onlyLink, titleOf } from "./link.js";

test("a pasted link is named for what it is", () => {
  for (const [url, name] of [["https://acme.atlassian.net/browse/PAY-214", "Jira PAY-214"], ["https://jira.acme.com/projects/PAY/browse/PAY-9?x=1", "Jira PAY-9"], ["https://linear.app/acme/issue/eng-12/add-limits", "Linear ENG-12"],
    ["https://github.com/acme/api/issues/31", "GitHub #31"], ["https://gitlab.acme.com/team/api/-/issues/7", "GitLab #7"], ["https://notion.so/Spec-1", "notion.so"]]) expect(linkIn(`Do this: ${url}.`)).toEqual({ url, name });
  for (const text of ["", "Add limits", "http://x.y/browse/A-1", "file:///etc/passwd"]) expect(linkIn(text)).toBe(null);
});

test("a ticket's name is its first sentence, cut at a word; for a bare link, what it links to", () => {
  const url = "https://linear.app/acme/issue/ENG-12";
  expect(titleOf("Add limits. Then more.")).toBe("Add limits");
  expect(titleOf(`${"word ".repeat(20)}`)).toBe(`${"word ".repeat(12).trim()}…`);
  expect([titleOf(url), titleOf(`${url}\nOnly the API.`), titleOf(`Fix the limiter: ${url}`)]).toEqual(["Linear ENG-12", "Only the API", "Fix the limiter"]);
  expect([onlyLink(` ${url}\n`), onlyLink(`${url} now`), onlyLink("x")]).toEqual([true, false, false]);
});
