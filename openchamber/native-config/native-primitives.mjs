import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const jsonc = require('./vendor/jsonc-parser/main.js');
export const hash = text => crypto.createHash('sha256').update(text).digest('hex');
export class NativeError extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}
const unsafe = new Set(['__proto__', 'prototype', 'constructor']);
export function parse(text) {
  const errors = [];
  const tree = jsonc.parseTree(text, errors, { allowTrailingComma: true });
  if (errors.length || tree?.type !== 'object') throw new NativeError('INVALID_JSONC');
  function inspect(node) {
    if (node.type === 'object') {
      const keys = new Set();
      for (const property of node.children ?? []) {
        const key = property.children[0].value;
        if (unsafe.has(key) || keys.has(key)) throw new NativeError('AMBIGUOUS_KEYS');
        keys.add(key);
      }
    }
    for (const child of node.children ?? []) inspect(child);
  }
  inspect(tree);
  return jsonc.getNodeValue(tree);
}
