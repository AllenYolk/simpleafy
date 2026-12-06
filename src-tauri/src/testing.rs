use std::path::PathBuf;
use std::sync::{MutexGuard, PoisonError};

/// A throwaway data directory, so a test writes into the app's own places
/// without touching the ones the author really uses.
pub(crate) struct TempLibrary {
    _data: tempfile::TempDir,
    _env: MutexGuard<'static, ()>,
}

impl TempLibrary {
    pub(crate) fn new() -> Self {
        let env = crate::paths::data_dir_env_lock();
        let data = tempfile::tempdir().unwrap();
        std::env::set_var("OLEAFLY_DATA_DIR", data.path());
        Self {
            _data: data,
            _env: env,
        }
    }

    pub(crate) fn project(&self, project_id: &str, files: &[(&str, &str)]) -> PathBuf {
        let root = crate::paths::create_project_dir(project_id).unwrap();
        for (relative, text) in files {
            let path = root.join(relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
        }
        root
    }
}

impl Drop for TempLibrary {
    fn drop(&mut self) {
        std::env::remove_var("OLEAFLY_DATA_DIR");
    }
}
