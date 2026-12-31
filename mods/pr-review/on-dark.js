// Whether the theme's background is dark, for colours of our own that need a set for each. Source of truth: shared/; copies
// are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.
const HEX = /^#[0-9a-f]{6}/i;
export const isHex = (c) => HEX.test(c ?? "");
const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0) / 255;
export const onDark = (t) => isHex(t.background) && light(t.background) < 0.5;
