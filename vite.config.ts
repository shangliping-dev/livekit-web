import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['shanglp.dpdns.org'], // ✅ 显式允许你的域名
    // 或者使用 allowedHosts: true 来允许所有主机名（不推荐用于生产）
  }
})
