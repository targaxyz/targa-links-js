Makes test/rust-findings.json from the Rust crate targa-links (a checkout
next to this repo, ../targa-links-rs):

  python3 scripts/rust-dump/texts.py ../targa-links-rs . > /tmp/texts.json
  (cd scripts/rust-dump && CARGO_TARGET_DIR=/tmp/rust-dump cargo run --release -q -- /tmp/texts.json) > /tmp/rust-out.json
  python3 scripts/rust-dump/compact.py /tmp/rust-out.json test/rust-findings.json
