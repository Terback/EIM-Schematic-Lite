// Browser storage namespace: every localStorage key and the IndexedDB name start with it.
//
// The default 'schematic-lite' is what V1 and all existing user data rely on: never rename it.
// When V2 replaces V1 at the same address it keeps this namespace, so users find their autosaved
// work, preferences and My Library again. A build that must NOT share data with another build on
// the same origin can set its own namespace with VITE_STORAGE_NS (lowercase letters, digits, '-').

const raw: unknown = import.meta.env.VITE_STORAGE_NS;

export const STORAGE_NS: string = typeof raw === 'string' && /^[a-z0-9-]+$/.test(raw) ? raw : 'schematic-lite';

/** `<namespace>:<name>`, e.g. 'schematic-lite:autosave'. */
export const storageKey = (name: string): string => `${STORAGE_NS}:${name}`;
