import base from './playwright.abonos.config.js'
export default {...base,testMatch:'class-correction.spec.js',workers:1,projects:[{name:'Chromium',use:{viewport:{width:1280,height:800},launchOptions:{...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})}}}]}
