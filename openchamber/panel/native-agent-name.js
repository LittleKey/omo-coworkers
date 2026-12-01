// OMO 3.0.8 looks up aliases on a plain object without an own-property check.
// These exact-case names resolve through Object.prototype instead of to agent IDs.
export const hasNativeAliasPrototypeCollision = name => Object.hasOwn(Object.prototype, name)
