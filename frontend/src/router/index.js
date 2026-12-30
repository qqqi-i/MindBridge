import {
  createRouter,
  createWebHashHistory
} from 'vue-router'

import { useAuthStore } from '../stores/auth'

import LoginView from '../views/LoginView.vue'
import StudentView from '../views/StudentView.vue'
import AdminView from '../views/AdminView.vue'

const router = createRouter({
  history: createWebHashHistory(),

  routes: [
    {
      path: '/',
      redirect: '/login'
    },
    {
      path: '/login',
      component: LoginView
    },
    {
      path: '/student',
      component: StudentView
    },
    {
      path: '/admin',
      component: AdminView
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/login'
    }
  ]
})

router.beforeEach((to) => {
  const auth = useAuthStore()

  if (!auth.isLoggedIn) {
    return to.path === '/login' ? true : '/login'
  }

  if (to.path === '/login') {
    return auth.home
  }

  if (to.path === '/admin' && !auth.isAdmin) {
    return '/student'
  }

  if (to.path === '/student' && auth.isAdmin) {
    return '/admin'
  }

  return true
})

export default router