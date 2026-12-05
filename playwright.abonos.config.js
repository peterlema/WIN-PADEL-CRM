import {defineConfig,devices} from '@playwright/test'
export default defineConfig({
 testDir:'./scripts/browser',testMatch:['abonos-desk.spec.js','abono-autonomia.spec.js','reservation-conflict-review.spec.js'],timeout:180000,fullyParallel:true,
 use:{serviceWorkers:'block',actionTimeout:15000,navigationTimeout:30000,baseURL:'http://127.0.0.1:5188',viewport:{width:1280,height:800},trace:'retain-on-failure'},
 projects:[{name:'Chrome',use:{...devices['Desktop Chrome'],channel:'chrome',viewport:{width:1280,height:800}}},{name:'Safari-WebKit',use:{...devices['Desktop Safari'],viewport:{width:1280,height:800}}}],
 webServer:{command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5188',url:'http://127.0.0.1:5188',reuseExistingServer:false},reporter:[['list']]
})
