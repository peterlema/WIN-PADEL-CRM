import {defineConfig,devices} from '@playwright/test'
export default defineConfig({
 testDir:'./scripts/browser',testMatch:'settlement-workbench.spec.js',timeout:180000,workers:2,
 use:{baseURL:'http://127.0.0.1:5198',actionTimeout:15000,navigationTimeout:30000,trace:'retain-on-failure'},
 projects:[{name:'Chrome-MacBook',use:{...devices['Desktop Chrome'],channel:'chrome',viewport:{width:1280,height:800}}},{name:'Safari-MacBook',use:{...devices['Desktop Safari'],viewport:{width:1280,height:800}}},{name:'Chrome-mobile',use:{...devices['Desktop Chrome'],channel:'chrome',viewport:{width:390,height:844},isMobile:true,hasTouch:true}}],
 webServer:{command:'npm run dev -- --host 127.0.0.1 --port 5198',url:'http://127.0.0.1:5198',reuseExistingServer:false},reporter:[['list']]
})
