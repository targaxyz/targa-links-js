# Packs the Rust dump into test/rust-findings.json: reasons as codes (the
# sentences listed once), fields equal to the default findings left out.
import json, sys
d = json.load(open(sys.argv[1]))
details = {}
def codes(rs):
    out = []
    for r in rs or []:
        if details.setdefault(r["code"], r["detail"]) != r["detail"]:
            raise SystemExit(f"two details for {r['code']}")
        out.append(r["code"])
    return " ".join(out)
def F(f):
    assert f["kind"] == "link" and "field" not in f, f
    return [f["label"], f["value"], f["span"]["start"], f["span"]["end"], f["confidence"], codes(f.get("reasons"))]
def A(a):
    s = a["span"]
    return [a["app"], a["form"], a["url"], a["host"], a["handle_or_code"], a["telegram"],
            s["start"] if s else None, s["end"] if s else None, a["confidence"], codes(a["reasons"])]
cases = []
for c in d["cases"]:
    base = [F(f) for f in c["findings"]]
    o = {"text": c["text"], "findings": base}
    opts = {}
    for name, fs in c["options"].items():
        v = [F(f) for f in fs]
        if v != base: opts[name] = v
    if opts: o["options"] = opts
    allow = [F(f) for f in c["options"]["allow"]]
    for key, ref in [("markdown", base), ("html", base), ("markdown_allow", allow), ("html_allow", allow)]:
        v = [F(f) for f in c[key]]
        if v != ref: o[key] = v
    o["app_links"] = [A(a) for a in c["app_links"]]
    urls = [c["text"]] + [f["value"] for f in c["findings"]]
    o["app_link"] = [[u, A(a)] for u, a in zip(urls, c["app_link"])]
    o["deceptive"] = [i for i, x in enumerate(c["deceptive"]) if x]
    cases.append(o)
out = {
    "about": "Answers of the Rust crate targa-links 0.2.0 (findings_with, findings_markdown, findings_html, app_links, app_link, is_deceptive) for the Rust test corpora, the vectors and the texts of its tests, made by scripts/rust-dump. A finding is [label, value, byte start, byte end, confidence, reason codes]; an app link is [app, form, url, host, handle_or_code, telegram, byte start, byte end, confidence, reason codes]. Fields equal to the default findings are left out; deceptive lists the indexes of app_link whose is_deceptive(text, url) is true.",
    "options": {
        "allow": {"allow": ["Example.com", "*.myapp.example", "t.me"], "mentions": True},
        "medium": {"mentions": True, "minConfidence": "medium"},
        "schemeless": {"plain": False, "disguised": False},
        "high": {"schemeless": False, "minConfidence": "high", "allow": ["whatsapp.com"]},
    },
    "details": details,
    "apps": d["apps"],
    "cases": cases,
}
cases = out.pop("cases")
with open(sys.argv[2], "w") as f:
    head = json.dumps(out, ensure_ascii=False, indent=1)
    f.write(head[:-2] + ',\n "cases": [\n')
    f.write(",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in cases))
    f.write("\n ]\n}\n")
