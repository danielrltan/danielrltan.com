export const heroState = {
  culled: false,
  wiping: false,
};

type Flag = "armed" | "cue";
const flags: Record<Flag, boolean> = { armed: false, cue: false };
const subs = new Set<() => void>();

export const heroHandoff = {
  get armed() {
    return flags.armed;
  },
  get cue() {
    return flags.cue;
  },
  set(flag: Flag) {
    if (flags[flag]) return;
    flags[flag] = true;
    subs.forEach((f) => f());
  },
  subscribe(cb: () => void) {
    subs.add(cb);
    return () => {
      subs.delete(cb);
    };
  },
};
