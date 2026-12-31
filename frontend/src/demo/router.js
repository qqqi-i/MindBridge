import { createRouter, createWebHashHistory } from 'vue-router'
import LoginView from '../views/LoginView.vue'
import StudentView from '../views/StudentView.vue'
import DemoAdmin from './DemoAdmin.vue'

// No production admin route or remote credentials exist in this build.
export default createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', component: LoginView },
    { path: '/student', component: StudentView },
    { path: '/admin', component: DemoAdmin },
    { path: '/:pathMatch(.*)*', redirect: '/login' }
  ]
})
