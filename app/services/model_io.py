"""OpenAI-compatible chat. No tool execution, key logging or mock fallback."""
import json
import httpx
from app.services.privacy import PrivacySanitizer

DEEPSEEK = "https://api.deepseek.com"

class ModelUnavailable(RuntimeError):
    pass

def request_parts(settings, messages, stream):
    base=settings.openai_base_url.rstrip("/")
    if not settings.openai_api_key.strip() or not settings.openai_model.strip():
        raise ModelUnavailable("未配置模型或 API 密钥")
    clean=PrivacySanitizer().sanitize
    history=[]
    instructions=[]
    structured=False
    for m in messages:
        role=m.role.lower()
        if role not in ("user","assistant","system"):
            raise ValueError("不支持的消息角色")
        content=clean(m.content)
        if role=="system":
            instructions.append(content)
            structured |= "只返回严格 JSON" in content
        else:
            history.append({"role":role,"content":content})
    if instructions:
        history.insert(0,{"role":"system","content":"\n\n".join(instructions)})
    body={"model":settings.openai_model,"temperature":0 if structured else settings.ai_temperature,
          "max_tokens":settings.ai_max_tokens,"stream":stream,"messages":history}
    if base in (DEEPSEEK, DEEPSEEK+"/v1"):
        body["thinking"]={"type":"disabled"}
        if structured:
            body["response_format"]={"type":"json_object"}
    return base+"/chat/completions", {"Authorization":"Bearer "+settings.openai_api_key.strip()}, body

def content_of(data,stream=False):
    if not isinstance(data,dict) or "error" in data:
        raise ModelUnavailable("模型服务返回错误")
    choices=data.get("choices")
    if choices==[] and stream and "usage" in data:
        return ""
    if not isinstance(choices,list) or not choices or not isinstance(choices[0],dict):
        raise ModelUnavailable("模型返回格式不完整")
    choice=choices[0]
    if choice.get("finish_reason") not in (None,"stop"):
        raise ModelUnavailable("生成提前终止")
    item=choice.get("delta" if stream else "message") or {}
    text=item.get("content") or ""
    if not isinstance(text,str) or (not stream and not text.strip()):
        raise ModelUnavailable("模型返回内容为空")
    return text

def complete(settings,messages):
    url,headers,payload=request_parts(settings,messages,False)
    with httpx.Client(timeout=httpx.Timeout(45,connect=8)) as client:
        response=client.post(url,headers=headers,json=payload)
        response.raise_for_status()
        return content_of(response.json())

async def decode(lines):
    emitted=False
    async for line in lines:
        if not line.startswith("data:"):
            continue
        raw=line[5:].strip()
        if raw=="[DONE]":
            if not emitted:
                raise ModelUnavailable("没有收到有效回复")
            return
        text=content_of(json.loads(raw),True)
        if text:
            emitted |= bool(text.strip())
            yield text
    raise ModelUnavailable("模型输出流未完整结束")

async def stream(settings,messages):
    url,headers,payload=request_parts(settings,messages,True)
    async with httpx.AsyncClient(timeout=httpx.Timeout(60,connect=8)) as client:
        async with client.stream("POST",url,headers=headers,json=payload) as response:
            response.raise_for_status()
            async for piece in decode(response.aiter_lines()):
                yield piece
