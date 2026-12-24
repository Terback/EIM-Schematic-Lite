// Product name shown in the interface. Configurable per build (the name may change): set
// VITE_PRODUCT_NAME / VITE_PRODUCT_STAGE (empty stage = no badge) in the environment or a .env file.
// Saved files, the file-format id, export comments and browser storage keys keep their
// 'Schematic Lite' names: existing projects and V1 exports depend on them
// (src/regression/v1Golden.test.ts).

const env = (v: unknown, fallback: string) => (typeof v === 'string' ? v.trim() : fallback);

export const PRODUCT_NAME = env(import.meta.env.VITE_PRODUCT_NAME, '') || 'EEDraw';
export const PRODUCT_STAGE = env(import.meta.env.VITE_PRODUCT_STAGE, 'Beta');
/** Brand attribution, shown with the product name wherever the product is named. */
export const BRAND_BY = 'by EIM Technology';
/** The company's main website: the toolbar logo opens it in a new tab. */
export const COMPANY_URL = 'https://eimtechnology.com/';
export const TAGLINE = 'Draw. Build. Simulate. Learn.';
/** Browser page title (index.html gets the same text from vite.config.ts). */
export const PAGE_TITLE = `${PRODUCT_NAME} – Free Online Circuit Simulator & Schematic Editor | EIM Technology`;
/** Name with its stage, e.g. "EEDraw (Beta)". */
export const PRODUCT_TITLE = PRODUCT_STAGE ? `${PRODUCT_NAME} (${PRODUCT_STAGE})` : PRODUCT_NAME;
