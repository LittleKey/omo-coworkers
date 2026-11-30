import fs from 'node:fs';
import { hash, parse, NativeError } from './native-primitives.mjs';

// Manifest entries describe prompt resources only, never native JSON fields.
export function loadPromptResources() {
  const manifest = parse(fs.readFileSync(new URL('./manifest.json', import.meta.url), 'utf8'));
  const prompts = manifest.prompts.map(entry => {
    const text = fs.readFileSync(new URL(entry.source, new URL('./', import.meta.url)), 'utf8');
    if (hash(text) !== entry.sha256) throw new NativeError('PAYLOAD_CHANGED');
    return { ...entry, text };
  });
  return { manifest, prompts };
}
