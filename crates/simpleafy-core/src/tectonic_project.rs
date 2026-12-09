use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::engine_spec::{EngineFlags, TEX_BUNDLE_MIRROR_URL, TEX_BUNDLE_UPSTREAM_URL};
use crate::{Error, ErrorKind, Result};

pub const MANIFEST: &str = "Tectonic.toml";
pub const MANIFEST_CHANGED: &str =
    "Tectonic.toml changed or became unreadable during compilation. Check it and compile again.";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TectonicMode {
    V1,
    V2,
}

impl TectonicMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::V1 => "v1",
            Self::V2 => "v2",
        }
    }
}

#[derive(Clone, Debug)]
pub struct TectonicProject {
    pub target: String,
    pub manifest_hash: crate::content::ContentHash,
    config: toml::Value,
}

fn invalid(message: impl std::fmt::Display) -> Error {
    Error::new(ErrorKind::InvalidInput, format!("{MANIFEST}: {message}"))
}

impl TectonicProject {
    pub fn read(
        root: &Path,
        requested: Option<TectonicMode>,
        shell_escape: bool,
    ) -> Result<Option<Self>> {
        if requested == Some(TectonicMode::V1) || !root.join(MANIFEST).is_file() {
            return Ok(None);
        }
        let path = crate::resolve_project_path(root, MANIFEST)?;
        let text = std::fs::read_to_string(path).map_err(invalid)?;
        let mut config: toml::Value = toml::from_str(&text).map_err(invalid)?;
        let doc = config
            .get_mut("doc")
            .and_then(toml::Value::as_table_mut)
            .ok_or_else(|| invalid("missing [doc] table"))?;
        let bundle = doc
            .get("bundle")
            .and_then(toml::Value::as_str)
            .ok_or_else(|| invalid("doc.bundle must specify the project's TeX bundle"))?;
        if !bundle.contains("://") && Path::new(bundle).is_relative() {
            let absolute = root.join(bundle).to_string_lossy().into_owned();
            doc.insert("bundle".into(), absolute.into());
        }
        let mut paths = vec![toml::Value::String(
            root.join("src").to_string_lossy().into_owned(),
        )];
        if let Some(extra) = doc.get("extra_paths") {
            let extra = extra
                .as_array()
                .ok_or_else(|| invalid("doc.extra_paths must be an array"))?;
            for path in extra {
                let path = path
                    .as_str()
                    .ok_or_else(|| invalid("extra search paths must be strings"))?;
                paths.push(root.join(path).to_string_lossy().into_owned().into());
            }
        }
        doc.insert("extra_paths".into(), paths.into());
        let outputs = config
            .get_mut("output")
            .and_then(toml::Value::as_array_mut)
            .ok_or_else(|| invalid("missing [[output]] profiles"))?;
        let pdf =
            |output: &&toml::Value| output.get("type").and_then(toml::Value::as_str) == Some("pdf");
        let chosen = outputs
            .iter()
            .filter(pdf)
            .find(|output| output.get("name").and_then(toml::Value::as_str) == Some("default"))
            .or_else(|| outputs.iter().find(|output| pdf(output)))
            .and_then(|output| output.get("name"))
            .and_then(toml::Value::as_str)
            .ok_or_else(|| invalid("at least one named PDF output is required"))?
            .to_owned();
        if chosen.is_empty()
            || chosen.contains(['/', '\\', ':'])
            || chosen.chars().any(char::is_control)
            || !matches!(
                Path::new(&chosen).components().next(),
                Some(Component::Normal(_))
            )
        {
            return Err(invalid("PDF output names must be single file names"));
        }
        for output in outputs {
            let output = output
                .as_table_mut()
                .ok_or_else(|| invalid("output profiles must be tables"))?;
            if output.get("name").and_then(toml::Value::as_str) != Some(chosen.as_str()) {
                continue;
            }
            output.insert("synctex".into(), true.into());
            if !shell_escape {
                output.insert("shell_escape".into(), false.into());
                output.remove("shell_escape_cwd");
            } else if let Some(cwd) = output.get("shell_escape_cwd").and_then(toml::Value::as_str) {
                let absolute = root.join(cwd).to_string_lossy().into_owned();
                output.insert("shell_escape_cwd".into(), absolute.into());
            }
        }
        Ok(Some(Self {
            target: chosen,
            config,
            manifest_hash: crate::content::ContentHash::digest(text.as_bytes()),
        }))
    }

    pub fn main_document(&self, root: &Path) -> Option<String> {
        let output = self.config["output"].as_array()?.iter().find(|output| {
            output.get("name").and_then(toml::Value::as_str) == Some(self.target.as_str())
        })?;
        let inputs: Vec<&str> = match output.get("inputs") {
            Some(toml::Value::String(input)) => vec![input],
            Some(toml::Value::Array(inputs)) => {
                inputs.iter().filter_map(toml::Value::as_str).collect()
            }
            _ => vec![
                output
                    .get("index")
                    .and_then(toml::Value::as_str)
                    .unwrap_or("index.tex"),
                output
                    .get("preamble")
                    .and_then(toml::Value::as_str)
                    .unwrap_or("_preamble.tex"),
            ],
        };
        let root = root.canonicalize().ok()?;
        let paths = self.config["doc"]["extra_paths"].as_array()?;
        let mut files = Vec::new();
        for input in inputs {
            if crate::SourceFamily::of(input).is_none() {
                continue;
            }
            for base in paths.iter().filter_map(toml::Value::as_str) {
                if let Ok(path) = Path::new(base).join(input).canonicalize() {
                    if path.is_file() && path.starts_with(&root) {
                        files.push(path);
                        break;
                    }
                }
            }
        }
        let path = files
            .iter()
            .find(|path| path.file_name().is_some_and(|name| name == "index.tex"))
            .or_else(|| files.first())?;
        Some(
            path.strip_prefix(root)
                .ok()?
                .to_string_lossy()
                .replace('\\', "/"),
        )
    }

    pub fn uses_mirror(&self) -> bool {
        self.config["doc"]["bundle"].as_str() == Some(TEX_BUNDLE_MIRROR_URL)
    }

    pub fn config_text(&self, upstream_fallback: bool) -> Result<String> {
        let mut config = self.config.clone();
        if upstream_fallback && self.uses_mirror() {
            config["doc"]["bundle"] = TEX_BUNDLE_UPSTREAM_URL.into();
        }
        toml::to_string(&config).map_err(invalid)
    }

    pub fn write_in(&self, directory: &Path, upstream_fallback: bool) -> Result<()> {
        std::fs::create_dir_all(directory.join("src"))?;
        crate::atomic::write_atomic(
            &directory.join(MANIFEST),
            self.config_text(upstream_fallback)?.as_bytes(),
        )?;
        Ok(())
    }

    pub fn pdf_in(&self, directory: &Path) -> PathBuf {
        directory
            .join("build")
            .join(&self.target)
            .join(Path::new(&self.target).with_extension("pdf"))
    }

    pub fn args(&self, flags: EngineFlags) -> Vec<String> {
        let mut args = vec![
            "-X".into(),
            "build".into(),
            format!("--target={}", self.target),
            "--keep-logs".into(),
            "--keep-intermediates".into(),
            "--print".into(),
        ];
        if flags.offline {
            args.push("--only-cached".into());
        }
        args
    }
}

pub fn manifest_is_current(root: &Path, expected: crate::content::ContentHash) -> bool {
    crate::resolve_project_path(root, MANIFEST)
        .ok()
        .and_then(|path| crate::content::ContentHash::digest_file(path).ok())
        == Some(expected)
}

pub fn retry_with_upstream_bundle(path: &Path) -> Result<bool> {
    let text = std::fs::read_to_string(path)?;
    let mut config: toml::Value = toml::from_str(&text).map_err(invalid)?;
    if config["doc"]["bundle"].as_str() != Some(TEX_BUNDLE_MIRROR_URL) {
        return Ok(false);
    }
    config["doc"]["bundle"] = TEX_BUNDLE_UPSTREAM_URL.into();
    crate::atomic::write_atomic(path, toml::to_string(&config).map_err(invalid)?.as_bytes())?;
    Ok(true)
}

pub fn stage_outputs(
    produced_pdf: &Path,
    adopted_pdf: &Path,
    include_pdf: bool,
) -> std::io::Result<()> {
    let Some(directory) = produced_pdf.parent() else {
        return Ok(());
    };
    let stem = produced_pdf
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy();
    let adopted = adopted_pdf
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy();
    let prefix = format!("{stem}.");
    let entries = match std::fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    for entry in entries {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let name = entry.file_name();
        let Some(suffix) = name.to_str().and_then(|name| name.strip_prefix(&prefix)) else {
            continue;
        };
        if !include_pdf && matches!(suffix, "pdf" | "synctex.gz" | "synctex") {
            continue;
        }
        let target = adopted_pdf.with_file_name(format!("{adopted}.{suffix}"));
        crate::atomic::copy_atomic(&entry.path(), &target)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
