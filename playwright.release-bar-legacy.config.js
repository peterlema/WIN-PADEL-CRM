import base from './playwright.bank.config.js'
export default {...base,
 testMatch:['bank.spec.js','bar-daily.spec.js','bar-private-accounts.spec.js','checkout.spec.js','money.spec.js','transfer-optional.spec.js'],
 workers:2,timeout:120000,
 use:{...base.use,viewport:{width:1280,height:800}},
}
