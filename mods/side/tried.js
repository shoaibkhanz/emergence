// Ticks a welcome card (mods/emergence-welcome): that feature has been used.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
import { shared, setShared } from "herdr";

export const tried = (id) => { if (id && !shared(`welcome.tried.${id}`)) setShared(`welcome.tried.${id}`, true); };
