import {defineConfig} from '@playwright/test';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
const webRoot=fileURLToPath(new URL('../../web/',import.meta.url));
const requireWeb=createRequire(new URL('../../web/package.json',import.meta.url));
const vite=join(dirname(requireWeb.resolve('vite/package.json')),'bin','vite.js');
export default defineConfig({
 testDir:'./live-e2e',timeout:120000,retries:0,workers:1,reporter:'list',
 outputDir:'test-results-live',
 use:{baseURL:'http://127.0.0.1:5188',browserName:'chromium',headless:true,
  launchOptions:{...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']},
  trace:'retain-on-failure',screenshot:'only-on-failure'},
 webServer:{cwd:webRoot,command:`"${process.execPath}" "${vite}" --host 127.0.0.1 --port 5188 --strictPort`,url:'http://127.0.0.1:5188',reuseExistingServer:false,timeout:60000}
});
