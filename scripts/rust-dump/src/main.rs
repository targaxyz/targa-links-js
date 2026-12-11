use serde_json::{json, Map, Value};
use targa_links::*;

fn main() {
    let inputs: Map<String, Value> = serde_json::from_str(&std::fs::read_to_string("inputs.json").unwrap()).unwrap();
    let mut out = Map::new();
    let mention = FindOptions::new().mentions(true);
    let strict = FindOptions::new().allow("example.com").allow("t.me").min_confidence(Confidence::Medium);
    for (group, texts) in inputs {
        let mut rows = Vec::new();
        for t in texts.as_array().unwrap() {
            let t = t.as_str().unwrap();
            let link = app_link(t);
            rows.push(json!({
                "text": t,
                "findings": findings(t),
                "mentions": findings_with(t, &mention),
                "strict": findings_with(t, &strict),
                "markdown": findings_markdown(t, &FindOptions::new()),
                "html": findings_html(t, &FindOptions::new()),
                "app_link": {"label": link.label(), "url": link.url, "host": link.host, "handle_or_code": link.handle_or_code,
                             "telegram": link.telegram.map(|k| k.as_str()), "reasons": link.reasons.iter().map(|r| r.code.clone()).collect::<Vec<_>>()},
            }));
        }
        out.insert(group, Value::Array(rows));
    }
    println!("{}", serde_json::to_string(&out).unwrap());
}
