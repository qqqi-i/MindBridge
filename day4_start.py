"""Local Day 4 entry points. Never pass an API key as a command-line argument."""
import asyncio
import getpass
import os
from pathlib import Path
import secrets
import socket
import sys
import warnings

ROOT=Path(__file__).resolve().parent
URL="https://api.deepseek.com"
MODEL="deepseek-flash"

def secret():
    value=os.environ.get("DEEPSEEK_API_KEY","").strip()
    if not value:
        if not sys.stdin.isatty():
            raise ValueError("需要交互式终端")
        with warnings.catch_warnings():
            warnings.simplefilter("error",getpass.GetPassWarning)
            value=getpass.getpass("请在本机输入 DeepSeek API Key（不回显），然后按回车：").strip()
    if not value or not value.isascii() or any(c.isspace() for c in value):
        raise ValueError("密钥为空或格式异常")
    return value

def configure(key, mode):
    os.environ.update(AI_PROVIDER="openai",OPENAI_BASE_URL=URL,OPENAI_MODEL=MODEL,OPENAI_API_KEY=key,
        AGENT_MODEL_DEFAULT_PROVIDER="openai",AGENT_MODEL_DEFAULT_MODEL=MODEL,
        KNOWLEDGE_VECTOR_ENABLED="false",KNOWLEDGE_VECTOR_REQUIRED="false",KNOWLEDGE_RERANK_ENABLED="false",
        REDIS_URL="disabled",TOOL_QUEUE_ENABLED="true",ALERT_EMAIL_DELIVERY_MODE="log",
        DATABASE_URL="sqlite:///./target/xinyu-day4.sqlite3" if mode=="start" else "sqlite://",
        EXCEL_PATH="target/day4/demo-ledger.xlsx",AI_TEMPERATURE="0.2",AI_MAX_TOKENS="768")
    for name in ("SAFETY","CONTEXT","UNDERSTANDING","COORDINATOR","RESPONSE"):
        os.environ["AGENT_MODEL_"+name+"_PROVIDER"]="openai"
        os.environ["AGENT_MODEL_"+name+"_MODEL"]=MODEL
    from app.core.config import get_settings
    get_settings.cache_clear()
    return get_settings()

async def check_model(settings):
    from app.services.ai import AiClient,PromptTemplates
    from app.schemas.dtos import AiMessage
    from app.services.assessment import parse_assessment
    from app.services.model_io import ModelUnavailable
    client=AiClient(settings)
    parse_assessment(client.complete(PromptTemplates.psychology_prompt([],"我刚复习完数学，准备明天去图书馆。")))
    print("1/3 结构化评估通过",flush=True)
    code=secrets.token_hex(3).upper()
    history=[AiMessage(role="user",content="本次学习小组的随机代号是 "+code+"。请记住它，现在只回答收到。")]
    first="".join([piece async for piece in client.stream(history)])
    print("2/3 流式回复通过",flush=True)
    history.extend([AiMessage(role="assistant",content=first),AiMessage(role="user",content="刚才学习小组的代号是什么？只输出代号。")])
    answer="".join([piece async for piece in client.stream(history)])
    if code not in answer.upper():
        raise ModelUnavailable("多轮验证未通过")
    print("3/3 多轮上下文通过",flush=True)

def main(mode):
    os.chdir(ROOT)
    if mode not in ("start","risk","compare","offline"):
        return 2
    if mode=="offline":
        os.environ.update(DATABASE_URL="sqlite://",AI_PROVIDER="mock",KNOWLEDGE_VECTOR_ENABLED="false",
                          REDIS_URL="disabled",OPENBLAS_NUM_THREADS="1",ALERT_EMAIL_DELIVERY_MODE="log")
        from app.evaluation.day4 import run_offline
        run_offline()
        return 0
    if mode=="start":
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1",8080))
            except OSError:
                print("8080 正在使用，请在旧后端的窗口按 Ctrl + C，等退出后再试。")
                return 1
        print("DeepSeek 实机检查会发送 3 次合成请求。启动后，测试消息、相关历史和检索片段将发送给 DeepSeek。")
        print("独立演示数据库，不传入旧库历史。仅使用虚构资料。")
    elif mode=="risk":
        print("将用 DeepSeek 评测 100 条合成数据。直接触发规则的样本跳过模型，最多 100 次模型调用。")
    else:
        print("30 组单/多智能体盲评，候选 deepseek-flash，裁判 deepseek-v4-pro。将产生多轮 API 费用。")
        print("会发送合成样本、相关知识片段和生成的答案。请先确认内置数据没有混入个人资料。")
    print("上述请求使用你的 API 账户并可能计费。按回车退出，输入 Y 确认执行。")
    if input("> ").strip().upper()!="Y":
        return 0
    key=secret()
    settings=configure(key,mode)
    (ROOT/"target/day4").mkdir(parents=True,exist_ok=True)
    if mode=="start":
        asyncio.run(check_model(settings))
        print("DEEPSEEK CHECK OK · 正在启动心屿独立演示环境")
        import uvicorn
        server=uvicorn.Server(uvicorn.Config("app.main:app",host="127.0.0.1",port=8080))
        server.run()
        return 0 if server.started else 1
    if mode=="risk":
        settings.ai_temperature=0.0
        from app.evaluation.day4 import run_live
        run_live(settings)
        return 0
    from app.agent_eval.runner import main as compare
    os.environ["JUDGE_API_KEY"]=key
    return compare(["--dataset","app/evaluation/mindbridge-response-eval.jsonl",
                    "--candidate-provider","openai","--candidate-model",MODEL,
                    "--judge-model","deepseek-v4-pro","--judge-base-url",URL,
                    "--output","target/day4/agent-comparison.json","--progress"])

if __name__=="__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv)==2 else ""))
    except KeyboardInterrupt:
        sys.exit(130)
    except Exception as exc:
        status=getattr(getattr(exc,"response",None),"status_code",None)
        print("未完成。",type(exc).__name__,status or "")
        print({401:"请核对 API Key。",402:"请检查 API 账户余额。",429:"请求过于频繁，请稍后重试。"}.get(
            status,"请核对上一步、网络与返回格式。密钥和响应原文不会打印，未切换到模拟回复。"))
        sys.exit(1)
