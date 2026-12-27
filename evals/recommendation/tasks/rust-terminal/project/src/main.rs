use std::fs;
use std::path::PathBuf;

use anyhow::{Context, Result};
use clap::Parser;

/// Print source files with line numbers.
#[derive(Parser)]
struct Args {
    #[arg(required = true)]
    files: Vec<PathBuf>,
}

fn main() -> Result<()> {
    for path in Args::parse().files {
        let source = fs::read_to_string(&path)
            .with_context(|| format!("could not read {}", path.display()))?;
        println!("{}", path.display());
        print_source(&source);
    }
    Ok(())
}

fn print_source(source: &str) {
    for (index, line) in source.lines().enumerate() {
        println!("{:>5}  {line}", index + 1);
    }
}
