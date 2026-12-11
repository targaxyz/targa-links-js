// Writes the Rust crate's answers for each text in the JSON list given as
// the first argument; scripts/rust-dump/compact.py packs them.
use serde_json::{json, Value};
use targa_links::*;

fn opts() -> Vec<(&'static str, FindOptions)> {
    vec![
        ("allow", FindOptions::new().allow("Example.com").allow("*.myapp.example").allow("t.me").mentions(true)),
        ("medium", FindOptions::new().mentions(true).min_confidence(Confidence::Medium)),
        ("schemeless", FindOptions::new().plain(false).disguised(false)),
        ("high", FindOptions::new().schemeless(false).min_confidence(Confidence::High).allow("whatsapp.com")),
    ]
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let texts: Vec<String> = serde_json::from_str(&std::fs::read_to_string(&args[1]).unwrap()).unwrap();
    let mut cases = Vec::new();
    for text in &texts {
        let default = FindOptions::new();
        let mut options = serde_json::Map::new();
        for (name, o) in opts() {
            options.insert(name.into(), json!(findings_with(text, &o)));
        }
        let found = findings(text);
        let mut urls: Vec<String> = vec![text.clone()];
        urls.extend(found.iter().map(|f| f.value.clone()));
        let one: Vec<Value> = urls.iter().map(|u| json!(app_link(u))).collect();
        let deceptive: Vec<bool> = urls.iter().map(|u| is_deceptive(text, u)).collect();
        cases.push(json!({
            "text": text,
            "findings": found,
            "options": options,
            "markdown": findings_markdown(text, &default),
            "html": findings_html(text, &default),
            "markdown_allow": findings_markdown(text, &opts()[0].1),
            "html_allow": findings_html(text, &opts()[0].1),
            "app_links": app_links(text),
            "app_link": one,
            "deceptive": deceptive,
        }));
    }
    let out = json!({"apps": apps(), "cases": cases});
    println!("{}", serde_json::to_string(&out).unwrap());
}
