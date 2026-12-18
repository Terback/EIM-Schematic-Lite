// Electrical connectivity (V2 Milestone 1). Pure: usable from the editor, tests and the worker.
export * from './types';
export { extractNetlist, schematicRules, powerName, isGroundSymbol } from './extract';
export type { ConnectivityRules, RuleContext, ExtractOptions } from './extract';
export { NEAR_MISS } from './diagnostics';
export { terminalKey, parseTerminalKey, sameTerminal, terminalLabel, partName, naturalCompare } from './identity';
export { netAtPoint, netOfAnchor, netMembers } from './query';
export type { NetAnchor } from './query';
