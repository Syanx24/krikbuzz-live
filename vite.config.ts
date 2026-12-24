import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
  plugins: [tailwindcss()],
  server: { fs: { deny: ['.env', '.env.*', '**/.git/**', '**/data/**', '**/*.pem'] } },
})
