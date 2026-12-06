use crate::project::ProjectMeta;

const ROOT_EXTENSIONS: [&str; 4] = ["tex", "ltx", "rtex", "rnw"];
const OVERLEAF_FLAVORS: [&str; 3] = ["pdflatex", "xelatex", "lualatex"];
const LATEXMK: &str = "latexmk";

/// The local side of a project's settings, as the service sees them.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Sides {
    pub(crate) main_doc: Option<String>,
    pub(crate) compiler: Option<String>,
}

impl Sides {
    pub(crate) fn local(meta: &ProjectMeta) -> Sides {
        Sides {
            main_doc: Some(meta.main_doc.clone()),
            compiler: Some(format!(
                "{}:{}",
                meta.engine.to_ascii_lowercase(),
                meta.tex_flavor.as_deref().unwrap_or_default()
            )),
        }
    }
}

/// The compiler the service runs, when the local one is one it runs too.
pub(crate) fn overleaf_compiler(local: &str) -> Option<String> {
    let (engine, flavor) = local.split_once(':')?;
    (engine == LATEXMK && OVERLEAF_FLAVORS.contains(&flavor)).then(|| flavor.to_owned())
}

/// Whether a file could be the project's main file.
pub(crate) fn may_be_root(path: &str) -> bool {
    path.rsplit_once('.').is_some_and(|(_, extension)| {
        ROOT_EXTENSIONS
            .iter()
            .any(|allowed| extension.eq_ignore_ascii_case(allowed))
    })
}
