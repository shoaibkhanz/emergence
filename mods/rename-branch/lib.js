// The rename dialog's checks, pure. They run on every keystroke, so they never call Git (slow over ssh): what they
// miss, `git branch -m` refuses, and the dialog shows Git's message.

// git check-ref-format's rules for a branch name (control characters are in \s or refused by git itself).
const BAD = /[\s~^:?*[\\]|\.\.|@\{|^@$|^[/.]|\/\.|\/$|\/\/|\.$|\.lock(\/|$)/;

// Whether `name` (trimmed) can replace `old`: null, it can; "" it can't, with nothing to say (unchanged); else why not.
export function nameProblem(name, { old, branches }) {
  const n = name.trim();
  if (!n) return "Type a name.";
  if (n === old) return "";
  if (n.startsWith("-")) return "A branch name can't start with -.";
  if (BAD.test(n)) return "Git won't take that name.";
  if (branches.includes(n)) return "That's already a branch."; // the name is in the field: a long one would wrap here
  return null;
}
