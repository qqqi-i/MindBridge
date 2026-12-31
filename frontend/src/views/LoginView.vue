<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElIcon } from 'element-plus'
import { User, Lock, View, ArrowRight, InfoFilled } from '@element-plus/icons-vue'
import BrandMark from '../components/BrandMark.vue'
import { useAuthStore } from '../stores/auth'

const router = useRouter()
const auth = useAuthStore()
const username = ref('')
const password = ref('')
const visible = ref(false)
const loading = ref(false)
const error = ref('')
const nameInput = ref(null)
const passInput = ref(null)

async function login() {
  if (loading.value) return
  const missingName = !username.value.trim()
  if (missingName || !password.value) {
    error.value = missingName ? '请先输入用户名。' : '请先输入密码。'
    const field = missingName ? nameInput : passInput
    field.value?.focus()
    return
  }
  loading.value = true
  error.value = ''
  visible.value = false
  try {
    await auth.login(username.value, password.value)
    password.value = ''
    await router.replace(auth.home)
  } catch (err) {
    error.value = err.message === '用户名或密码错误'
      ? '用户名或密码有误，请重新输入。'
      : '登录暂时不可用，请检查后端服务和前端代理。'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="landing">
    <section class="island" :aria-label="auth.demo ? '心屿在线体验' : '心屿登录'">
      <!-- 整个圆角框共用一张风景图。品牌、文案和登录控件都是独立 HTML 元素。 -->
      <img class="painting" src="/xinyu-monet.png" width="1672" height="941"
        alt="" fetchpriority="high" draggable="false" />

      <header class="intro">
        <BrandMark />
        <h1>给心情，留一段<em>课间</em>。</h1>
        <p>在忙碌的校园生活里，<br />这里有一座愿意倾听你的小岛。</p>
      </header>

      <form v-if="auth.demo" class="demo-form" aria-labelledby="welcome" @submit.prevent="router.push('/student')">
        <h2 id="welcome">体验心屿</h2>
        <p class="subtitle">以学生身份开启对话，再切换到管理端，看看一段对话如何转交人工跟进。</p>
        <button class="xy-action submit" type="submit">开始学生体验</button>
        <button class="demo-secondary" type="button" @click="router.push('/admin')">体验管理端</button>
        <p class="demo-note">仅供演示，请使用虚构内容。回复由本地规则模拟，无真人值守，不提供医疗或紧急救助。对话仅保存在当前页面，刷新即清除。</p>
      </form>
      <form v-else novalidate aria-labelledby="welcome" @submit.prevent="login"
        @input="error = ''" :aria-busy="loading">
        <h2 id="welcome">欢迎回来</h2>
        <p class="subtitle">登录心屿，继续你的对话。</p>

        <label for="username">用户名</label>
        <div class="box">
          <el-icon aria-hidden="true"><User /></el-icon>
          <input id="username" ref="nameInput" v-model="username" name="username"
            autocomplete="username" placeholder="请输入用户名" maxlength="120"
            autocapitalize="off" spellcheck="false" :readonly="loading" required />
        </div>

        <label for="password">密码</label>
        <div class="box">
          <el-icon aria-hidden="true"><Lock /></el-icon>
          <input id="password" ref="passInput" v-model="password" name="password" required
            :type="visible ? 'text' : 'password'" autocomplete="current-password"
            placeholder="请输入密码" :readonly="loading" />
          <button class="eye" type="button" :aria-label="visible ? '隐藏密码' : '显示密码'"
            :title="visible ? '隐藏密码' : '显示密码'" :disabled="loading"
            aria-controls="password" @mousedown.prevent @click="visible = !visible">
            <el-icon v-if="visible" aria-hidden="true"><View /></el-icon>
            <svg v-else class="closed-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.65" stroke-linecap="round" aria-hidden="true">
              <path d="M2.5 8.5Q12 19.5 21.5 8.5M5.7 11.5 3.5 14M9.7 13.6 9 16.7M14.3 13.6 15 16.7M18.3 11.5 20.5 14" />
            </svg>
          </button>
        </div>

        <p class="error" role="alert">{{ error }}</p>
        <button class="xy-action submit" type="submit" :disabled="loading">
          {{ loading ? '正在登录…' : '登录心屿' }}
          <el-icon v-if="!loading" aria-hidden="true"><ArrowRight /></el-icon>
        </button>
        <div class="hint">
          <el-icon aria-hidden="true"><InfoFilled /></el-icon>
          <span>学生和管理员使用同一登录入口</span>
        </div>
      </form>
    </section>
  </main>
</template>

<style scoped>
.landing {
  min-height: 100vh;
  min-height: 100svh;
  display: grid;
  place-items: center;
  grid-template-columns: minmax(0,1fr);
  padding: clamp(18px,4vh,60px) 4.1vw;
  background: var(--mist);
}
.island {
  --login-ink: #103b35;
  --copy: #234940;
  width: min(100%, 1540px, max(920px, 163svh));
  min-height: 520px;
  aspect-ratio: 16 / 9;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  container-type: inline-size;
  display: grid;
  grid-template-columns: 58.9% 31.7% 9.4%;
  background-color: var(--mint);
  border-radius: clamp(22px,2.4vw,38px);
  box-shadow: 0 18px 54px -17px rgba(31,78,63,.17), 0 3px 12px #254b3f06;
  color: var(--login-ink);
}
.painting, .island::after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.painting {
  z-index: -2;
  object-fit: cover;
  object-position: 16% bottom;
}
/* 雾色跨越整幅画，登录区没有单独的色块或卡片。 */
.island::after {
  content: "";
  z-index: -1;
  background: linear-gradient(105deg, rgba(238,249,243,.09), transparent 36%, rgba(244,248,239,.14) 67%, rgba(248,249,241,.23));
}
.intro {
  min-width: 0;
  padding: 3.55cqw 0 0 4.65cqw;
}
.intro :deep(.xy-brand) {
  gap: .85cqw;
  --mark: clamp(37px,3.65cqw,56px);
}
.intro :deep(.xy-brand img) { width: var(--mark); height: var(--mark) }
.intro :deep(.xy-brand strong) { font-size: clamp(21px,2.08cqw,32px) }
.intro :deep(.xy-brand span) { font-size: clamp(15px,1.42cqw,22px); color: #0a584f }
h1 {
  font-family: "Songti SC","STSong","Noto Serif CJK SC","SimSun",serif;
  font-size: clamp(26px,3.35cqw,52px);
  font-weight: 600;
  letter-spacing: .015em;
  color: #094e46;
  line-height: 1.28;
  margin: 4.1cqw 0 1.65cqw;
}
em { position: relative; font-style: normal; isolation: isolate }
em::after {
  content: "";
  position: absolute;
  left: -4%;
  right: -7%;
  bottom: 1%;
  height: .21em;
  background: #f6bd65;
  border-radius: 70% 40% 65% 25%;
  z-index: -1;
  transform: rotate(-3deg);
}
.intro p {
  color: var(--copy);
  font-size: clamp(15px,1.395cqw,22px);
  line-height: 1.9;
}
form {
  min-width: 0;
  align-self: start;
  padding-block: 12.25cqw 3.7cqw;
}
h2 {
  font-size: clamp(30px,2.9cqw,45px);
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: .015em;
}
.subtitle {
  font-size: clamp(15px,1.38cqw,21px);
  margin: 1.18cqw 0 2.8cqw;
  color: var(--copy);
}
label {
  display: block;
  font-weight: 600;
  font-size: clamp(14px,1.32cqw,20px);
  line-height: 1.5;
  margin-bottom: max(7px,.64cqw);
}
.box {
  display: flex;
  align-items: center;
  padding-left: max(14px,1.47cqw);
  height: clamp(48px,4.58cqw,71px);
  color: #244b44;
  background: rgba(251,255,250,.34);
  border: 1px solid #4d7068;
  border-radius: clamp(10px,1.02cqw,16px);
  transition: border-color .2s, background .2s, box-shadow .2s;
}
.box + label { margin-top: max(16px,1.95cqw) }
.box:focus-within {
  background-color: rgba(252,255,253,.68);
  border-color: var(--sea);
  box-shadow: 0 0 0 3px #116b602a;
}
.box .el-icon { font-size: clamp(18px,1.62cqw,25px) }
input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  padding: 0 max(10px,1.04cqw);
  height: 100%;
  background: transparent;
  font-size: clamp(16px,1.33cqw,21px);
}
input::placeholder { font-size: clamp(14px,1.28cqw,20px); color: #36544d }
/* 只移除这个密码输入框的 Edge 原生按钮，保留浏览器的密码填充功能。 */
#password::-ms-reveal { display: none }
.eye {
  display: grid;
  place-items: center;
  width: clamp(46px,4.25cqw,66px);
  height: 100%;
  border-radius: inherit;
}
.eye:hover { color: #083830 }
.closed-eye { width:clamp(18px,1.62cqw,25px); height:auto }
.error {
  display: grid;
  align-items: center;
  min-height: max(32px,3.02cqw);
  font-size: clamp(13px,1.15cqw,16px);
  line-height: 1.55;
  color: #76251f;
  font-weight: 600;
}
.submit {
  width: 100%;
  height: clamp(49px,4.62cqw,72px);
  border-radius: clamp(11px,1.03cqw,16px);
  font-size: clamp(16px,1.62cqw,25px);
  letter-spacing: .025em;
  gap: max(8px,.9cqw);
}
.submit .el-icon { font-size: .9em }
.hint {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: max(6px,.58cqw);
  margin-top: max(16px,1.98cqw);
  color: #203f3a;
  font-size: clamp(13px,1.23cqw,19px);
  line-height: 1.55;
}
.hint .el-icon { font-size: 1.13em }
@media (max-width: 1160px), (max-height: 660px) {
  .island { grid-template-columns: 55% 39% 6% }
  form { align-self: center; padding-block: 5.5cqw 2.7cqw }
  .intro { padding-top: 4.2cqw }
  .intro p { font-size: 14px }
  h1 { margin-top: 3.4cqw }
  .island::after { background: linear-gradient(100deg,transparent 35%,rgba(243,249,241,.5) 69%,rgba(248,249,241,.48)) }
}
@media (max-width: 840px) {
  .landing { padding: 16px clamp(12px,4vw,24px) }
  .island {
    aspect-ratio: auto;
    width: min(100%,540px);
    min-height: 0;
    grid-template-columns: minmax(0,1fr);
    padding: clamp(22px,6.6vw,34px) clamp(20px,6.7vw,40px) 0;
    border-radius: 24px;
  }
  .painting { object-position: 21% bottom }
  .island::after {
    background: linear-gradient(180deg,rgba(237,250,245,.35),rgba(240,250,245,.78) 38%,rgba(240,250,245,.86) 61%,rgba(242,250,243,.76) 70%,transparent 82%);
  }
  .intro { padding: 0 }
  .intro :deep(.xy-brand) { gap: 8px; --mark: 35px }
  h1 { margin: 18px 0 0; font-size: clamp(21px,7.6cqw,32px) }
  .intro p { margin-top: 10px; font-size: 14px; line-height: 1.65 }
  form { padding-block: 26px clamp(220px,81cqw,276px) }
  h2 { font-size: 26px }
  .subtitle { margin: 5px 0 18px; font-size: 14px }
  .box { background-color: rgba(252,255,250,.46) }
  .hint { font-size: 12px; margin-top: 14px }
}
@media (max-width: 840px) and (max-height: 780px) {
  .intro p { display: none }
  h1 { margin-top: 12px }
  form { padding-block: 20px 203px }
  .subtitle { margin-bottom: 14px }
}
.demo-form { align-self:center; padding-top:4cqw }
.demo-form .subtitle { line-height:1.8; font-size:clamp(16px,1.28cqw,19px) }
.demo-secondary { width:100%; margin-top:14px; border-radius:12px; border:1px solid var(--sea); background:#f5fff6ae; color:var(--deep); min-height:48px; font-weight:600 }
.demo-secondary:hover { background:#f4fff9 }
.demo-note { font-size:14px; line-height:1.8; color:#234940; margin-top:20px; text-wrap:pretty }
@media(max-width:840px) {
  .demo-form { padding-top:24px; padding-bottom:clamp(140px,52cqw,235px) }
  .demo-note { padding:10px 12px; border-radius:12px; background:#f4fff4cb; margin-top:14px }
}
</style>
