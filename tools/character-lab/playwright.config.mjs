import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./e2e',timeout:90000,retries:0,workers:1,reporter:'list',
 use:{baseURL:'http://127.0.0.1:5187',browserName:'chromium',headless:true,
  launchOptions:{...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{}),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']},
  trace:'retain-on-failure',screenshot:'only-on-failure'},
 webServer:{command:'npm run dev -- --port 5187 --strictPort',url:'http://127.0.0.1:5187',reuseExistingServer:false,timeout:30000}
});
