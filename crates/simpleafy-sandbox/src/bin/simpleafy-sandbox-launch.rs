fn main() {
    std::process::exit(simpleafy_sandbox::entry(|| None).unwrap_or(2));
}
