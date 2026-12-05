import base from './playwright.abonos.config.js'
const origin='http://127.0.0.1:5537'
export default {
 ...base,testMatch:'academy-past-class.spec.js',workers:1,
 use:{...base.use,baseURL:origin},
 webServer:process.env.PLAYWRIGHT_DIST?undefined:{...base.webServer,url:origin,command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5537 --strictPort'},
}
