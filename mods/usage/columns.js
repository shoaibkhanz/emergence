// Which of a table's columns fit beside its names. Columns have fixed widths, so in a narrow panel they used to print
// over the names. Pure (tested).
const GAP = 8;

// Each table: the least room its names need, its columns as [id, width] with the most useful first, and what the
// panel's and the card's edges take from the panel's width.
export const TABLES = {
  compare: { name: 150, cols: [["smooth", 108], ["held", 108], ["cost", 104], ["runs", 36], ["loops", 64], ["commit", 108]], edge: 60 },
  anatomy: { name: 210, cols: [["per1M", 72], ["per1kOut", 72], ["perCommit", 72], ["readPerOut", 72]], edge: 60 }, // its names and token bar
  skills: { name: 110, cols: [["n", 64], ["cost", 104], ["smooth", 88], ["perCommit", 104], ["commits", 104]], edge: 80 },
  breakdown: { name: 90, cols: [["n", 70], ["cost", 70], ["perCommit", 110], ["commits", 90]], edge: 100 }, // an open skill's
};

// The ids that fit in `room`, taking the columns in order and stopping at the first that doesn't. `first` (the sorted
// column) goes before the rest.
export function fitColumns(room, name, cols, first = null) {
  const order = [...cols.filter(([id]) => id === first), ...cols.filter(([id]) => id !== first)];
  const shown = new Set();
  let used = name;
  for (const [id, w] of order) {
    used += w + GAP;
    if (used > room) break;
    shown.add(id);
  }
  return shown;
}

export const columnsOf = (table, width, first) => fitColumns(width - TABLES[table].edge, TABLES[table].name, TABLES[table].cols, first);
