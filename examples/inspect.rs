//! `cargo run --release --example inspect -- file.3mf`: the report as JSON.
fn main() {
    let path = std::env::args().nth(1).expect("usage: inspect <file.3mf>");
    match nsh_app_3mf_inspector::parser::inspect(std::path::Path::new(&path)) {
        Ok(report) => println!("{}", serde_json::to_string_pretty(&report).unwrap()),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
