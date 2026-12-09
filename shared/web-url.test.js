import { test, expect } from "bun:test";
import { forgeOrder, webHost, webUrl, remoteWeb, commitWebUrl } from "./web-url.js";

const OID = "a".repeat(40);

test("forgeOrder: the likely forge first, the other as fallback (GitHub Enterprise or an alias has no 'github' in it)", () => {
  expect(forgeOrder("https://github.com/a/b.git")).toEqual(["github", "gitlab"]);
  expect(forgeOrder("git@github.com:a/b.git")).toEqual(["github", "gitlab"]);
  expect(forgeOrder("https://gitlab.com/neatly-health-agents/agent-factory.git")).toEqual(["gitlab", "github"]);
  expect(forgeOrder("git@ghe-corp:team/app.git")).toEqual(["gitlab", "github"]);
  expect(forgeOrder("")).toEqual(["gitlab", "github"]);
});

test("webHost and webUrl: only exactly http(s)://host/path, each part encoded", () => {
  expect(webHost("https://gitlab.com/grp/sub/shop", "grp/sub/shop")).toBe("gitlab.com");
  expect(webHost("https://github.com:8443/own/shop", "own/shop")).toBe(null);
  expect(webUrl({ url: "https://github.com/own/shop", nwo: "own/shop" }, ["commit", "a b"])).toBe("https://github.com/own/shop/commit/a%20b");
  expect(webUrl({ url: "http://github.com/own/shop", nwo: "own/shop" }, ["commit", OID])).toBe(null);
});

test("remoteWeb: https, ssh:// and git@host: remotes as a web project, the sign-in, ssh port, .git and last / dropped", () => {
  const web = (url, nwo) => ({ url, nwo });
  expect(remoteWeb("git@github.com:own/shop.git")).toEqual(web("https://github.com/own/shop", "own/shop"));
  expect(remoteWeb("ssh://git@gitlab.example.com:2222/grp/sub/shop.git")).toEqual(web("https://gitlab.example.com/grp/sub/shop", "grp/sub/shop"));
  expect(remoteWeb("https://github.com/own/shop/")).toEqual(web("https://github.com/own/shop", "own/shop"));
  expect(remoteWeb("https://ann:tok3n@gitlab.com/grp/shop.git\n")).toEqual(web("https://gitlab.com/grp/shop", "grp/shop"));
});

test("commitWebUrl: GitHub's /commit/ and GitLab's /-/commit/, from SSH and https remotes", () => {
  expect(commitWebUrl("git@github.com:own/shop.git", OID)).toBe(`https://github.com/own/shop/commit/${OID}`);
  expect(commitWebUrl("https://github.com/own/shop.git", OID)).toBe(`https://github.com/own/shop/commit/${OID}`);
  expect(commitWebUrl("git@gitlab.com:grp/sub/shop.git", OID)).toBe(`https://gitlab.com/grp/sub/shop/-/commit/${OID}`);
  expect(commitWebUrl("https://gitlab.com/grp/shop", OID)).toBe(`https://gitlab.com/grp/shop/-/commit/${OID}`);
  expect(commitWebUrl("https://gitlab.com/grp/github-mirror.git", OID)).toBe(`https://gitlab.com/grp/github-mirror/-/commit/${OID}`);
});

test("commitWebUrl: a sign-in never reaches the address; a local path, file://, a port or nothing gives null", () => {
  expect(commitWebUrl("https://ann:tok3n@github.com/own/shop.git", OID)).not.toContain("tok3n");
  for (const remote of ["/srv/git/shop.git", "../shop", "file:///srv/git/shop.git", "https://github.com:8443/own/shop.git",
    "http://github.com/own/shop", "git@github.com:shop.git", "git@github.com:-x/shop", "", null, undefined]) expect(commitWebUrl(remote, OID)).toBe(null);
});

test("commitWebUrl: an ssh alias or a one-name host says no web address, rather than opening a dead page", () => {
  for (const remote of ["git@github-work:own/shop.git", "c:foo/bar", "localhost:own/shop", "javascript:a/b", "mailto:a/b", "data:text/html/x", "ssh://git@box/own/shop.git"])
    expect(commitWebUrl(remote, "abc")).toBeNull();
});

test("commitWebUrl: GitHub's and GitLab's ssh-only hosts give their web host; Bitbucket, Codeberg and Azure get their own shape", () => {
  expect(commitWebUrl("ssh://git@ssh.github.com:443/own/shop.git", "abc")).toBe("https://github.com/own/shop/commit/abc");
  expect(commitWebUrl("ssh://git@altssh.gitlab.com:443/own/shop.git", "abc")).toBe("https://gitlab.com/own/shop/-/commit/abc");
  expect(commitWebUrl("git@bitbucket.org:own/shop.git", "abc")).toBe("https://bitbucket.org/own/shop/commits/abc");
  expect(commitWebUrl("git@codeberg.org:own/shop.git", "abc")).toBe("https://codeberg.org/own/shop/commit/abc");
  expect(commitWebUrl("https://org@dev.azure.com/org/proj/_git/shop", "abc")).toBe("https://dev.azure.com/org/proj/_git/shop/commit/abc");
});
