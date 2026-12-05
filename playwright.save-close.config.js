import {defineConfig} from '@playwright/test'
export default defineConfig({
 testDir:'./scripts/browser',testMatch:['save-close-standard.spec.js','calendar-attendance-save.spec.js','abonos-desk.spec.js'],
 fullyParallel:true,workers:2,retries:0,timeout:120000,
 use:{actionTimeout:20000,baseURL:'http://127.0.0.1:5188',viewport:{width:1280,height:800},trace:'retain-on-failure'},
 projects:[{name:'Chrome',use:{browserName:'chromium',channel:'chrome'}},{name:'Safari-WebKit',use:{browserName:'webkit'}}],
 webServer:{command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5188',url:'http://127.0.0.1:5188',reuseExistingServer:false},reporter:[['list']],
})
