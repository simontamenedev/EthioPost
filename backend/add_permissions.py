"""Run from backend/:  python add_permissions.py   (commit your work first)."""
import ast
import re
from pathlib import Path

ROUTES = Path("app/api/routes")
PREFIXES = {
    "/agents": "agents", "/branches": "branches", "/districts": "districts",
    "/commission-rates": "commission_rates", "/commission-rules": "commission_rules",
    "/crm": "crm", "/imports": "imports", "/fsps": "fsps",
    "/service-types": "service_types", "/service-type-targets": "service_type_targets",
}
OLD = {"AdminUser", "CurrentUser", "BranchAdmin"}
UPDATE_VERBS = ("/stage", "/complete", "/reopen", "/relink")  # POSTs that change existing data


def action(method: str, path: str) -> str:
    if method == "post":
        return "Update" if path.endswith(UPDATE_VERBS) else "Create"
    return {"get": "View", "put": "Update", "patch": "Update", "delete": "Delete"}[method]


def convert(src: str) -> str | None:
    tree = ast.parse(src)
    router = next((n for n in tree.body if isinstance(n, ast.Assign)
                   and getattr(n.targets[0], "id", "") == "router"), None)
    if router is None or "CanView =" in src:
        return None
    prefix = next((k.value.value for k in router.value.keywords if k.arg == "prefix"), None)
    module = PREFIXES.get(prefix)
    if module is None:
        return None

    lines = src.encode().splitlines(keepends=True)  # ast columns are byte offsets
    edits = []  # (line, start, end, text)
    for fn in tree.body:
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for dec in fn.decorator_list:
            if not (isinstance(dec, ast.Call) and getattr(dec.func, "value", None)
                    and getattr(dec.func.value, "id", "") == "router"):
                continue
            name = "Can" + action(dec.func.attr, dec.args[0].value)
            for arg in fn.args.args:
                a = arg.annotation
                if isinstance(a, ast.Name) and a.id in OLD:
                    edits.append((a.lineno, a.col_offset, a.end_col_offset, name))
            break  # stacked put/patch share one signature

    aliases = "".join(
        f'Can{a} = Annotated[User, Depends(require_permission("{module}", "{a.lower()}"))]\n'
        for a in ("View", "Create", "Update", "Delete"))
    edits.append((router.end_lineno + 1, 0, 0, "\n" + aliases))

    if "bind_audit_context)]" not in src:
        col = router.end_col_offset - 1
        edits.append((router.end_lineno, col, col, ", dependencies=[Depends(bind_audit_context)]"))

    last_import = max(n.end_lineno for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom)))
    imports = ("from typing import Annotated\nfrom fastapi import Depends\n"
               "from app.api.audit_ctx import bind_audit_context\n"
               "from app.api.perm import require_permission\nfrom app.models import User\n")
    edits.append((last_import + 1, 0, 0, imports))

    for line, start, end, text in sorted(edits, reverse=True):
        while line > len(lines):
            lines.append(b"\n")
        row = lines[line - 1]
        lines[line - 1] = row[:start] + text.encode() + row[end:]
    out = b"".join(lines).decode()

    # drop AdminUser / CurrentUser from the deps import once nothing uses them
    def tidy(m: re.Match) -> str:
        rest = out[:m.start()] + out[m.end():]
        keep = [n for n in (x.strip() for x in m[1].split(",")) if n not in OLD or re.search(rf"\b{n}\b", rest)]
        return f"from app.api.deps import {', '.join(keep)}\n" if keep else ""

    out = re.sub(r"^from app\.api\.deps import ([^(\n]+)\n", tidy, out, flags=re.M)
    ast.parse(out)
    return out


if __name__ == "__main__":
    for path in sorted(ROUTES.glob("*.py")):
        new = convert(path.read_text())
        if new:
            path.write_text(new)
            print("updated", path)