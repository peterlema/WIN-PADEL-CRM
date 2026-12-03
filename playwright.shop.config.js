import {defineConfig} from '@playwright/test'
export default defineConfig({
 testDir:'./scripts/browser',testMatch:'shop.spec.js',fullyParallel:true,workers:2,retries:0,timeout:120000,
 use:{baseURL:'http://127.0.0.1:5185',trace:'retain-on-failure'},
 projects:[{name:'Chrome escritorio',use:{browserName:'chromium',channel:'chrome',viewport:{width:1280,height:800}}},{name:'Safari móvil',use:{browserName:'webkit',viewport:{width:390,height:844},isMobile:true,hasTouch:true}}],
 webServer:{command:'npm run preview -- --host 127.0.0.1 --port 5185',url:'http://127.0.0.1:5185',reuseExistingServer:false,timeout:30000},reporter:[['list'],['html',{open:'never'}]]
})
