import {defineConfig,mergeConfig} from 'vite'
import base from './vite.config.js'
// Separate build for the isolated fixture preview; never changes the app entry point.
export default mergeConfig(base,defineConfig({build:{outDir:'/tmp/win-adm02-preview-build',emptyOutDir:true,rollupOptions:{input:'adm02-preview.html',output:{inlineDynamicImports:true}}}}))
