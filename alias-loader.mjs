import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    let subpath = specifier.slice(2);
    if (!subpath.includes('.')) subpath += '.js';
    const fullPath = join(process.cwd(), 'dist', subpath);
    return { shortCircuit: true, url: pathToFileURL(fullPath).href };
  }
  return nextResolve(specifier, context);
}
