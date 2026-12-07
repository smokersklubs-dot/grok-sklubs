import {defineConfig} from '@playwright/test';
import {fileURLToPath} from 'node:url';
const repoRoot=fileURLToPath(new URL('../../',import.meta.url));
export default defineConfig({
 testDir:'./live-e2e',timeout:120000,retries:0,workers:1,reporter:'list',
 outputDir:'test-results-live',
 use:{baseURL:'http://127.0.0.1:5188',browserName:'chromium',headless:true,
  launchOptions:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']},
  trace:'retain-on-failure',screenshot:'only-on-failure'},
 webServer:{cwd:repoRoot,command:'npm run dev -w web -- --host 127.0.0.1 --port 5188 --strictPort',url:'http://127.0.0.1:5188',reuseExistingServer:false,timeout:60000}
});
