import { execSync } from 'node:child_process'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

/** 构建时取当前 Git 提交，打在页面页脚上，用来分辨浏览器/CDN 是否还在用旧包。 */
function currentCommit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
}

// GitHub Pages 项目站点地址为 https://<user>.github.io/leleat/
// 本地开发与 preview 也统一使用该 base，避免部署后才暴露路径问题。
export default defineConfig(({ command, mode }) => {
  // Keep ordinary builds usable offline, but never ship a read-only Pages build by accident.
  if (command === 'build' && process.env.npm_lifecycle_event === 'deploy') {
    const env = loadEnv(mode, process.cwd(), 'VITE_SUPABASE_')
    let url: URL | undefined
    try { url = new URL(env.VITE_SUPABASE_URL?.trim() ?? '') } catch { /* Report invalid URLs without logging config. */ }
    const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim()
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error('Pages 发布需要有效的 HTTPS VITE_SUPABASE_URL；未发布只读版本。')
    }
    let publicKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
    if (!publicKey && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) {
      try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon' }
      catch { /* Reject invalid and privileged keys before bundling. */ }
    }
    if (!publicKey) {
      throw new Error('Pages 发布需要 Supabase publishable key 或旧版 anon key；未发布只读版本。')
    }
  }
  return {
    plugins: [vue()],
    base: '/leleat/',
    define: {
      __BUILD_COMMIT__: JSON.stringify(currentCommit()),
    },
  }
})
