"""Package the verified browser build for its independent Vercel project."""

import json
import re
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path


def main():
    web = Path(__file__).resolve().parents[1] / "web"
    source = web / "dist"
    if not (source / "index.html").is_file():
        raise SystemExit("Run npm run build in web before packaging the preview.")
    if any(path.is_symlink() for path in source.rglob("*")):
        raise SystemExit("The static build must not contain symbolic links.")
    settings = json.loads((web / "vercel.json").read_text(encoding="utf-8"))
    routes = []
    for rule in settings.get("headers", []):
        pattern = rule["source"]
        if pattern == "/(.*)":
            pattern = "^/(.*)$"
        elif pattern == "/service-worker.js":
            pattern = "^" + re.escape(pattern) + "$"
        else:
            raise SystemExit(f"Review the new header route before packaging: {pattern}")
        routes.append({
            "src": pattern,
            "headers": {item["key"]: item["value"] for item in rule["headers"]},
            "continue": True,
        })
    routes.append({"handle": "filesystem"})
    hosting = (web / ".vercel").resolve()
    if not hosting.is_relative_to(web.resolve()):
        raise SystemExit("Hosting output must remain inside the web checkout.")
    hosting.mkdir(exist_ok=True)
    staged = Path(tempfile.mkdtemp(prefix="output-next-", dir=hosting))
    shutil.copytree(source, staged / "static")
    (staged / "config.json").write_text(
        json.dumps({"version": 3, "routes": routes}, indent=2) + "\n", encoding="utf-8"
    )
    output = hosting / "output"
    if output.exists():
        if output.is_symlink() or getattr(output.lstat(), "st_file_attributes", 0) & 0x400:
            raise SystemExit("Hosting output must not be a symbolic link.")
        for path in output.rglob("*"):
            if path.is_symlink() or getattr(path.lstat(), "st_file_attributes", 0) & 0x400 or not path.resolve().is_relative_to(output.resolve()):
                raise SystemExit("Hosting output must not contain links outside its directory.")
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        shutil.copytree(output, hosting / f"output-previous-{stamp}")
        # Windows editors may hold a watch handle on the output directory.
        # Keep that directory, remove stale files, and replace only its contents.
        incoming = {path.relative_to(staged) for path in staged.rglob("*") if path.is_file()}
        for path in output.rglob("*"):
            if path.is_file() and path.relative_to(output) not in incoming:
                path.unlink()
        shutil.copytree(staged, output, dirs_exist_ok=True)
    else:
        staged.rename(output)
    print("Packaged web/dist as web/.vercel/output; previous artifacts retained locally.")


if __name__ == "__main__":
    main()
