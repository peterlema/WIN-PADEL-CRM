import {defineConfig} from '@playwright/test'
export default defineConfig({
 testDir:'./scripts/browser',testMatch:'daily-control.spec.js',workers:2,timeout:30000,
 use:{baseURL:'http://127.0.0.1:5224',viewport:{width:1280,height:800},trace:'retain-on-failure'},
 projects:[{name:'Chrome',use:{browserName:'chromium',channel:'chrome'}},{name:'WebKit',use:{browserName:'webkit'}}],
 reporter:[['list'],['html',{outputFolder:'playwright-report/adm02',open:'never'}]],outputDir:'test-results/adm02',
 webServer:process.env.ADM02_EXTERNAL_SERVER?undefined:{command:'node node_modules/vite/bin/vite.js --config vite.daily-control-test.config.js --host 127.0.0.1 --port 5224 --strictPort',url:'http://127.0.0.1:5224',env:{VITE_WIN_API_URL:'/functions/v1/win-api',VITE_WIN_DAILY_CONTROL_API_URL:'/__adm02-test/api'},reuseExistingServer:false,timeout:60000},
})
