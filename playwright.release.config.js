import base from './playwright.abonos.config.js'
export default {...base,
 testMatch:['payment-adjustments.spec.js','reception-autonomy.spec.js','abonos-desk.spec.js','calendar-attendance-save.spec.js','class-participants.spec.js','fixed-classes.spec.js','shop.spec.js','admin-reports.spec.js','bar-products-finance.spec.js'],
 workers:2,
 webServer:{...base.webServer,command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5188 --strictPort --force'},
}
