import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Plugin de génération de `version.json` dans le bundle de production uniquement (`apply: 'build'`),
 * afin de ne pas salir `public/version.json` lors de `vite dev`, `vitest` ou de la capture média.
 */
function versionBusterPlugin(): Plugin {
  const pkgPath = path.resolve(process.cwd(), 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string }
  const appVersion = pkg.version || '1.1.0'

  return {
    name: 'version-buster-plugin',
    apply: 'build',
    generateBundle() {
      const serializedVersion = JSON.stringify({
        version: appVersion,
        buildTime: new Date().toISOString(),
      }, null, 2) + '\n'
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: serializedVersion,
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    versionBusterPlugin(),
  ],
  server: {
    port: 5177,
    strictPort: true,
    host: '0.0.0.0',
    hmr: process.env.DISABLE_HMR !== 'true',
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-firebase', test: /node_modules[\\/](@?firebase)[\\/]/ },
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-lucide', test: /node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: [
      'src/services/__tests__/chantierPont2TroupeDiapason.test.ts',
      'src/**/*.vitest.test.{ts,tsx}',
    ],
  },
})
