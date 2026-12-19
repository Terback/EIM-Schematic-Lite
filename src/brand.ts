// Product name shown in the interface. Configurable per build (the name may change): set
// VITE_PRODUCT_NAME / VITE_PRODUCT_STAGE (empty stage = no badge) in the environment or a .env file.
// Saved files, the file-format id, export comments and browser storage keys keep their
// 'Schematic Lite' names: existing projects and V1 exports depend on them
// (src/regression/v1Golden.test.ts).

const env = (v: unknown, fallback: string) => (typeof v === 'string' ? v.trim() : fallback);

export const PRODUCT_NAME = env(import.meta.env.VITE_PRODUCT_NAME, '') || 'EIM Circuit Studio';
export const PRODUCT_STAGE = env(import.meta.env.VITE_PRODUCT_STAGE, 'Beta');
export const TAGLINE = 'Design. Simulate. Verify. Learn.';
/** Name with its stage, e.g. "EIM Circuit Studio (Beta)". */
export const PRODUCT_TITLE = PRODUCT_STAGE ? `${PRODUCT_NAME} (${PRODUCT_STAGE})` : PRODUCT_NAME;
