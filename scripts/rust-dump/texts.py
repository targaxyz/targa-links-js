# Collects the texts the parity fixture is built from.
import json, re, sys
RS = sys.argv[1]
JS = sys.argv[2]

def literals(src):
    out = []
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if c == "'":
            m = re.match(r"'(\\u\{[0-9a-fA-F]+\}|\\.|[^\\'])'", src[i:])
            if m:
                i += m.end(); continue
            i += 1; continue
        if c == 'r' and src[i+1:i+3] in ('#"', '"') and (i == 0 or not (src[i-1].isalnum() or src[i-1] == '_')):
            hashes = 0; j = i + 1
            while src[j] == '#': hashes += 1; j += 1
            if src[j] == '"':
                end = src.index('"' + '#' * hashes, j + 1)
                out.append(src[j+1:end]); i = end + 1 + hashes; continue
        if c == 'b' and i + 1 < n and src[i+1] == '"' and not (src[i-1].isalnum() or src[i-1] == '_'):
            i += 1; c = '"'
        if c == '"':
            j = i + 1; s = []
            while src[j] != '"':
                if src[j] == '\\':
                    e = src[j+1]
                    if e == 'n': s.append('\n'); j += 2
                    elif e == 't': s.append('\t'); j += 2
                    elif e == 'r': s.append('\r'); j += 2
                    elif e == '0': s.append('\0'); j += 2
                    elif e == 'u':
                        k = src.index('}', j); s.append(chr(int(src[j+3:k], 16))); j = k + 1
                    elif e == 'x':
                        s.append(chr(int(src[j+2:j+4], 16))); j += 4
                    elif e == '\n':
                        j += 2
                        while src[j] in ' \t\n\r': j += 1
                    else: s.append(e); j += 2
                else:
                    s.append(src[j]); j += 1
            out.append(''.join(s)); i = j + 1; continue
        i += 1
    return out

texts = []
d = json.load(open(f"{RS}/tests/disguised.json")); texts += [c["text"] for c in d["cases"]]
texts += json.load(open(f"{RS}/tests/innocent.json"))["lines"]
def walk(v):
    if isinstance(v, str): texts.append(v)
    elif isinstance(v, list):
        for x in v: walk(x)
    elif isinstance(v, dict):
        for x in v.values(): walk(x)
walk(json.load(open(f"{JS}/test/vectors.json")))
for f in ["tests/findings.rs", "src/lib.rs", "src/apps.rs", "src/markup.rs", "README.md"]:
    src = open(f"{RS}/{f}").read()
    if f.endswith(".md"):
        lits = literals("\n".join(re.findall(r"```rust\n(.*?)```", src, re.S)))
    else:
        lits = literals(src)
    texts += lits
for s in literals(open(f"{RS}/tests/pathological.rs").read()):
    texts.append(s); texts.append(s * 3)
# The sentence the apps test builds around each URL.
for s in literals(open(f"{RS}/tests/findings.rs").read()):
    if "://" in s or s.startswith(("tg:", "skype:")):
        texts.append(f"write to {s} now")
seen = set(); out = []
for t in texts:
    if t not in seen and len(t) < 5000:
        seen.add(t); out.append(t)
json.dump(out, sys.stdout, ensure_ascii=False)
print(len(out), file=sys.stderr)
