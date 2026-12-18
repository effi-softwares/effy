#!/usr/bin/env python3
"""People read "warehouse"; the code keeps `shop` (134, research R9).

Fails a string literal or JSX text - outside tests and comments - that contains a space and the word shop/shops (any
case), or is exactly "Shop"/"Shops". `shopping`/`shopper` never match, nor a code name inside the text: `public.shop`,
`${shop.name}`, `shop_id`. Named exceptions live in scripts/warehouse-words.allow (`path:needle  # reason`).
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCOPE = [
    "apps/shop-web/src", "apps/back-office/src", "packages/web-kit/src", "packages/emails/templates",
    "apis/edge-api/shared/src/notifications", "apis/edge-api/shop/src", "apis/edge-api/admin/src",
    "apis/edge-api/orders/src", "apps/driver-mobile/shared/src/commonMain",
]
EXTS = (".ts", ".tsx", ".kt", ".json")
# composeResources/files: the app's built-in documents, generated from packages/legal-content (128) and worded there.
SKIP = re.compile(r"(\.test\.|\.spec\.|__tests__/|/commonTest/|Test\.kt$|/_generated/|\.fixtures\.json$|/test/|/composeResources/files/)")

WORD = re.compile(r"(?<![.\w$/-])[Ss][Hh][Oo][Pp][Ss]?(?![\w.(/-])")
LIT = re.compile(r'"(?:[^"\\\n]|\\.)*"|\'(?:[^\'\\\n]|\\.)*\'|`(?:[^`\\]|\\.)*`', re.S)
JSX = re.compile(r">([^<>{}\n]*[A-Za-z][^<>{}\n]*)<")

def strip_comments(src: str) -> str:
    out, i, n = [], 0, len(src)
    while i < n:
        c = src[i]
        if c in "\"'`":
            q, j = c, i + 1
            while j < n and src[j] != q:
                if src[j] == "\\": j += 1
                if q != "`" and src[j] == "\n": break
                j += 1
            out.append(src[i:j + 1]); i = j + 1
        elif src.startswith("//", i) and (i == 0 or src[i - 1] != ":"):
            j = src.find("\n", i); i = n if j < 0 else j
        elif src.startswith("/*", i):
            j = src.find("*/", i + 2); seg = src[i:(n if j < 0 else j + 2)]
            out.append("\n" * seg.count("\n")); i = n if j < 0 else j + 2
        else:
            out.append(c); i += 1
    return "".join(out)

def allowed():
    path = os.path.join(ROOT, "scripts/warehouse-words.allow")
    rules = []
    if os.path.exists(path):
        for line in open(path):
            line = line.split("#", 1)[0].strip()
            if line and ":" in line:
                f, needle = line.split(":", 1)
                rules.append((f.strip(), needle.strip()))
    return rules

SQL = re.compile(r"\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|WITH|CASE WHEN|JOIN|WHERE)\b")
LOG = re.compile(r"(\blog\.(error|warn|info|debug)\(|console\.(log|warn|error)\(|Logger\.|println\()")

def offends(text: str) -> bool:
    body = text.strip()
    if SQL.search(body): return False
    if body in ("Shop", "Shops"): return True
    if " " not in body: return False
    # Template code inside a literal is code, not words.
    body = re.sub(r"\$\{[^}]*\}|\{\w+\}", " ", body)
    return bool(WORD.search(body))

def main() -> int:
    rules, hits = allowed(), []
    for base in SCOPE:
        for dirpath, _, files in os.walk(os.path.join(ROOT, base)):
            for name in files:
                full = os.path.join(dirpath, name); rel = os.path.relpath(full, ROOT)
                if not name.endswith(EXTS) or SKIP.search(rel) or "node_modules" in rel: continue
                src = open(full, encoding="utf-8").read()
                code = src if name.endswith(".json") else strip_comments(src)
                found = []
                for m in LIT.finditer(code):
                    start = code.rfind("\n", 0, m.start()) + 1
                    end = code.find("\n", m.end()); end = len(code) if end < 0 else end
                    # A log line is for the people running the platform, never a screen.
                    if LOG.search(code[start:end]) or LOG.search(code[max(0, m.start() - 120):m.start()]): continue
                    found.append(m.group(0)[1:-1])
                if name.endswith(".tsx"): found += [m.group(1) for m in JSX.finditer(code)]
                for text in found:
                    if not offends(text): continue
                    if any(rel.endswith(f) and needle in text for f, needle in rules): continue
                    line = src[: src.find(text)].count("\n") + 1 if text in src else 0
                    hits.append(f"{rel}:{line}: {text.strip()[:140]}")
    if "--count" in sys.argv:
        print(len(hits)); return 0
    if hits:
        print('✗ a person reads "shop" (134 B-01): people read "warehouse"; the code name `shop` stays in code only.')
        print("\n".join(hits))
        print(f"{len(hits)} hit(s). Reword, or add a named exception with its reason to scripts/warehouse-words.allow.")
        return 1
    print('✓ warehouse words - no screen, email, refusal or driver string says "shop"')
    return 0

if __name__ == "__main__":
    sys.exit(main())
