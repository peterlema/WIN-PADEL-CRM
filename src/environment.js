export const demoMode = () => /^#\/demo(?:\/|$)/.test((window.location?.hash||'').split('?')[0])
export const isDemo = typeof window !== 'undefined' && demoMode()
const memory = () => {
  const values = new Map()
  return {getItem: k => values.get(String(k)) ?? null, setItem: (k,v) => values.set(String(k),String(v)), removeItem: k => values.delete(String(k)), clear: () => values.clear()}
}
// Demo drafts, tokens and preferences are ephemeral too. Real sessions remain untouched.
export const sessionStore = isDemo || typeof window === 'undefined' ? memory() : window.sessionStorage
export const localStore = isDemo || typeof window === 'undefined' ? memory() : window.localStorage
export function enterDemo(){ window.location.hash = '#/demo/caja'; window.location.reload() }
export function leaveDemo(){ window.location.hash = '#/'; window.location.reload() }
