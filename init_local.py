"""Create the local demo configuration once. No credentials go to stdout."""
import os
from pathlib import Path
import secrets


def main():
    root = Path(__file__).resolve().parent
    template = (root / ".env.example").read_text(encoding="utf-8")
    for role in ("STUDENT", "ADMIN"):
        key = f"DEMO_{role}_PASSWORD="
        template = template.replace(key, key + secrets.token_urlsafe(20), 1)
    try:
        fd = os.open(root / ".env", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        raise SystemExit("检测到已有 .env，未覆盖。请检查其中的两个演示密码。")
    with os.fdopen(fd, "w", encoding="utf-8") as out:
        out.write(template)
    print("已创建 .env，两个演示密码保存在本机。请勿分享或提交该文件。")


if __name__ == "__main__":
    main()
