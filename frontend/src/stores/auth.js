import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null)

  let authorization = ''

  const isLoggedIn = computed(() => !!user.value)

  const isAdmin = computed(() =>
    user.value?.roles?.some(
      role => role.authority === 'ROLE_ADMIN'
    ) ?? false
  )

  const home = computed(() => {
    if (!user.value) return '/login'
    return isAdmin.value ? '/admin' : '/student'
  })

  async function login(username, password) {
    const bytes = new TextEncoder().encode(
      `${username.trim()}:${password}`
    )

    const value = 'Basic ' + btoa(
      String.fromCharCode(...bytes)
    )

    const response = await fetch('/api/profile', {
      headers: {
        Authorization: value
      }
    })

    if (response.status === 401) {
      throw new Error('用户名或密码错误')
    }

    if (!response.ok) {
      throw new Error(`登录失败，状态码 ${response.status}`)
    }

    const data = await response.json()

    if (!data.roles?.some(role =>
      ['ROLE_ADMIN', 'ROLE_USER'].includes(role.authority)
    )) {
      throw new Error('当前账号没有可用角色')
    }

    authorization = value
    user.value = data
  }

  function getHeaders() {
    return {
      Authorization: authorization
    }
  }

  function logout() {
    user.value = null
    authorization = ''
  }

  return {
    user,
    isLoggedIn,
    isAdmin,
    home,
    login,
    logout,
    getHeaders
  }
})