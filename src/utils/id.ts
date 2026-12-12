let counter = 0;

/** Short unique id with a type prefix (c_ component, w_ wire, j_ junction, t_ text). */
export function newId(prefix: string): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${counter.toString(36)}`;
}
