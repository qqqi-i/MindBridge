import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

const demoFile = name => fileURLToPath(new URL('./src/demo/' + name, import.meta.url))

export default defineConfig(({mode}) => {
  const demo = loadEnv(mode, process.cwd(), 'VITE_PUBLIC_DEMO').VITE_PUBLIC_DEMO === 'true'
  return {
    plugins: [vue(), demo && {
      name: 'offline-demo',
      apply: 'build',
      transformIndexHtml() {
        return [{
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: "connect-src 'none'; form-action 'none'"
          },
          injectTo: 'head-prepend'
        }]
      }
    }],
    // The public build never imports the production authentication, router or HTTP client.
    resolve: { alias: demo ? {
      './router/index.js': demoFile('router.js'),
      '../stores/auth': demoFile('session.js'),
      '../api/xinyu.js': demoFile('session.js')
    } : {} },

    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,

      proxy: demo ? {} : {
        '/api': {
          target: 'http://127.0.0.1:8080',
          changeOrigin: true
        },

        '/actuator': {
          target: 'http://127.0.0.1:8080',
          changeOrigin: true
        }
      }
    }
  }
})
