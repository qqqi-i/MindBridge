# <img src="frontend/public/xinyu.svg" width="32" alt=""> 心屿 MindBridge

面向校园心理支持场景的多智能体对话系统。学生可以在同一段对话里从 AI 陪伴切换到人工留言。管理员接手后，可以查看风险报告、回复学生并单独记录跟进情况。结案后，学生可以在原对话中继续使用 AI。

**[在线体验心屿](https://qqqi-mindbridge.alluringcoyote256.chatgpt.site)** · [本地运行](#本地运行) · [验证方法](#验证方法) · [返回 GitHub 主页](https://github.com/qqqi-i)

选择「开始学生体验」，用虚构的考试压力场景发起对话，再切换到管理端接手、留言。回到学生端，就能在原对话里看到这条留言。

体验版免登录，回复由浏览器内的规则生成。刷新页面会清除对话。没有真人值守，也不提供医疗或紧急救助，请勿输入个人信息。

## 一条消息如何处理

1. **理解与评估**　FastAPI 接收消息，协调智能体分配任务。理解和安全智能体分别判断意图与风险信号，安全规则可以改变回复路径。
2. **检索与回复**　上下文智能体按需调取对话历史、校园知识库和支持策略。回复智能体生成候选方案，经审核后通过 SSE 逐步返回。
3. **人工跟进**　风险报告、个案和预警由后台任务队列处理。管理员可在 Vue 工作台查看执行轨迹，区分内部记录和学生可见的留言。

相关实现见 [事件驱动运行时](app/agents/event_driven_runtime.py)、[知识检索](app/services/knowledge.py)、[人工接手](app/api/handoff.py) 和 [前端工作台](frontend/src/components/HandoffDesk.vue)。

## 本地运行

建议使用 Python 3.12 和 Node.js 22.12 以上版本。默认采用 SQLite、本地关键词检索和模拟回复，无需模型密钥、Redis 或外部数据库。

在项目根目录执行以下命令。Windows PowerShell 使用 `.\.venv\Scripts\Activate.ps1` 激活环境，macOS 和 Linux 可将激活命令换成 `source .venv/bin/activate`。

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python init_local.py
python -m uvicorn app.main:app --host 127.0.0.1 --port 8080
```

另开一个终端，从项目根目录启动 Vue 前端。

```sh
cd frontend
npm ci
npm run dev
```

打开 [心屿登录页](http://127.0.0.1:5173/)。首次运行 `init_local.py` 会生成仅保存在本机的 `.env`。学生账号 `student` 对应 `DEMO_STUDENT_PASSWORD`，管理员账号 `admin` 对应 `DEMO_ADMIN_PASSWORD`。两个角色可分别在普通窗口和隐私窗口登录。密码只在空数据库初始化时写入，之后修改配置不会重置既有账号。

### 单独构建在线体验版

在 `frontend/` 目录执行 `npm ci`，将环境变量 `VITE_PUBLIC_DEMO` 设为 `true` 后执行 `npm run build`。把 `dist/` 发布到站点根目录即可。此模式只使用[浏览器内的模拟会话](frontend/src/demo/session.js)，无需启动 Python 服务或配置模型密钥。恢复完整模式时请取消该变量并重新构建。

## 验证方法

在已激活 Python 环境的项目根目录运行后端测试和离线集成检查，随后进入前端目录执行测试与构建。

```sh
python -m unittest discover -s tests
python -m app.harness.runner
cd frontend
npm test
npm run build
```

测试使用合成样本。集成检查在 `target/harness/` 下单独创建数据库与报告，覆盖风险规则、智能体调度、知识检索、API 和任务队列。

## 数据与使用边界

- 本项目用于演示和工程验证。请只输入虚构信息，勿用于真实学生服务、医疗诊断或紧急求助。本地完整模式下，默认邮件预警只记录日志，人工留言需要本机管理员主动处理。
- 本地数据库可能保存会话和报告。请勿公开 `.env`、数据库、台账、导出记录或模型文件。演示版采用 HTTP Basic 认证，只应在本机运行。
- 接入 Ollama 或兼容 OpenAI 的服务前，请查看 [配置项](app/core/config.py)。启用云端模型会向服务商发送相关内容，并可能产生费用。MySQL、Chroma 和 MCP 等可选组件的依赖见 [requirements-optional.txt](requirements-optional.txt)。仓库不含模型权重。
