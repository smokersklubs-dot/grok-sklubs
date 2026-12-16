import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
const root = new URL('./server/src/migrations/', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(root) && /^\.\/[\w-]+\.js$/.test(specifier)) {
      const typed = new URL(specifier.replace(/\.js$/, '.ts'),context.parentURL);
      if (existsSync(typed)) return nextResolve(typed.href,context);
    }
    return nextResolve(specifier,context);
  }
});
