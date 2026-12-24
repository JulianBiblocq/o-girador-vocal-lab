import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithOxc } from 'vite';

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (specifier.startsWith('.') || specifier.startsWith('/')) {
      for (const ext of ['.ts', '.tsx', '.js', '.jsx', '/index.ts']) {
        try {
          return await nextResolve(specifier + ext, context);
        } catch {}
      }
    }
    throw err;
  }
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.ts') || url.endsWith('.tsx') || url.endsWith('.jsx')) {
    const filePath = fileURLToPath(url);
    const raw = readFileSync(filePath, 'utf8');
    const lang = url.endsWith('.tsx') ? 'tsx' : url.endsWith('.jsx') ? 'jsx' : 'ts';
    const transformed = await transformWithOxc(raw, filePath, {
      lang,
      ...(lang === 'tsx' || lang === 'jsx' ? { jsx: { runtime: 'classic' } } : {}),
    });
    return {
      format: 'module',
      shortCircuit: true,
      source: transformed.code,
    };
  }
  return nextLoad(url, context);
}

try {
  register(import.meta.url);
} catch {}
