import {defineConfig,devices} from '@playwright/test'
export default defineConfig({
 testDir:'./scripts/browser',testMatch:['calendar-colors.spec.js','class-participants.spec.js'],fullyParallel:true,
 use:{baseURL:'http://127.0.0.1:5186',trace:'retain-on-failure'},
 projects:[{name:'Chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}},{name:'Safari-WebKit',use:{...devices['Desktop Safari']}}],
 webServer:{command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5186',url:'http://127.0.0.1:5186',reuseExistingServer:false},
 reporter:[['list']]
})
