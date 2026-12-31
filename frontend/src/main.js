import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'element-plus/dist/index.css'
import './styles/xinyu.css'
import App from './App.vue'
import router from './router/index.js'

const app = createApp(App)
app.use(createPinia())
app.use(router)

const titles = { '/login': '登录', '/student': '我的对话', '/admin': '管理中心' }
router.afterEach(to => {
  const demo = import.meta.env.VITE_PUBLIC_DEMO === 'true'
  document.title = (demo && to.path === '/login' ? '在线体验' : titles[to.path] || '校园心理支持') + ' · 心屿 MindBridge'
})
app.mount('#app')
