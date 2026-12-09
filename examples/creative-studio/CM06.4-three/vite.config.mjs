import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
export default defineConfig({base:'./',build:{rollupOptions:{input:{game:fileURLToPath(new URL('./index.html',import.meta.url)),editor:fileURLToPath(new URL('./editor.html',import.meta.url)),terrain:fileURLToPath(new URL('./terrain.html',import.meta.url))}}}});
