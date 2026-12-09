//! Read access to a sandboxed working folder, and the sandbox an agent
//! runs in.
//!
//! The paper reader needs to read a file that lives inside a task's working
//! folder without following links out of it, so the path is checked against
//! the allowed list and opened with the capability filesystem. The same
//! allowed list describes what an agent may write to, which the sandbox
//! builder turns into a sandbox specification.

use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt, OpenOptionsSyncExt};
use cap_std::fs::{Dir, OpenOptions};

pub const MAX_FILE_BYTES: usize = 1024 * 1024;

#[cfg(windows)]
fn is_reparse_point(metadata: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt as _;
    metadata.file_attributes() & 0x400 != 0
}

#[cfg(not(windows))]
fn is_reparse_point(_metadata: &std::fs::Metadata) -> bool {
    false
}

pub fn relative_path(value: &str, allow_root: bool) -> Result<PathBuf, String> {
    if value.contains(['\\', '\0', ':']) {
        return Err("Use a relative path inside the task workspace.".into());
    }
    let path = Path::new(value);
    if (value.is_empty() || value == ".") && allow_root {
        return Ok(PathBuf::new());
    }
    if value.is_empty()
        || path.components().any(|component| {
            !matches!(component, Component::Normal(_))
                || component.as_os_str().to_str().is_some_and(|name| {
                    [".git", ".simpleafy", ".private"]
                        .iter()
                        .any(|sensitive| name.eq_ignore_ascii_case(sensitive))
                })
        })
    {
        return Err("Use a relative path inside the task workspace.".into());
    }
    Ok(path.to_path_buf())
}

pub struct TaskFiles {
    pub root: PathBuf,
    directory: Dir,
    pub allowed: Vec<PathBuf>,
}

impl TaskFiles {
    pub fn open(root: &Path, allowed_paths: &[String]) -> Result<Self, String> {
        let metadata = std::fs::symlink_metadata(root)
            .map_err(|_| "The task workspace is unavailable.".to_string())?;
        if !metadata.is_dir() || metadata.file_type().is_symlink() || is_reparse_point(&metadata) {
            return Err("The task workspace must be a real directory.".into());
        }
        let root = root.canonicalize().map_err(|error| error.to_string())?;
        let directory = Dir::open_ambient_dir(&root, cap_std::ambient_authority())
            .map_err(|_| "The task workspace could not be opened.".to_string())?;
        let allowed = allowed_paths
            .iter()
            .map(|path| relative_path(path, false))
            .collect::<Result<Vec<_>, _>>()?;
        if allowed.is_empty() {
            return Err("The task has no allowed project paths.".into());
        }
        Ok(Self {
            root,
            directory,
            allowed,
        })
    }

    pub fn allows(&self, path: &Path) -> bool {
        self.allowed
            .iter()
            .any(|allowed| path == allowed || path.starts_with(allowed))
    }

    fn checked(&self, value: &str) -> Result<PathBuf, String> {
        let path = relative_path(value, false)?;
        if !self.allows(&path) {
            return Err("That path is outside this task's allowed project files.".into());
        }
        Ok(path)
    }

    pub fn parent(&self, path: &Path, create: bool) -> Result<(Dir, PathBuf), String> {
        let mut directory = self
            .directory
            .try_clone()
            .map_err(|error| error.to_string())?;
        let components = path.components().collect::<Vec<_>>();
        let (name, parents) = components.split_last().ok_or("Choose a file path.")?;
        for component in parents {
            let name = Path::new(component.as_os_str());
            if create {
                match directory.create_dir(name) {
                    Ok(()) => {}
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
                    Err(error) => {
                        return Err(format!("The task folder could not be created: {error}"))
                    }
                }
            }
            directory = directory.open_dir_nofollow(name).map_err(|_| {
                "The task path contains a link or an unavailable folder.".to_string()
            })?;
        }
        Ok((directory, PathBuf::from(name.as_os_str())))
    }

    pub fn exists(&self, value: &str) -> Result<bool, String> {
        let path = self.checked(value)?;
        let (directory, name) = match self.parent(&path, false) {
            Ok(found) => found,
            Err(_) if !self.root.join(&path).parent().is_some_and(Path::exists) => {
                return Ok(false)
            }
            Err(error) => return Err(error),
        };
        match directory.symlink_metadata(&name) {
            Ok(metadata) if metadata.is_symlink() => {
                Err("The task path contains a link or an unavailable folder.".into())
            }
            Ok(_) => Ok(true),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
            Err(error) => Err(format!("The task file could not be checked: {error}")),
        }
    }

    pub fn read_bytes(&self, value: &str, max_bytes: u64) -> Result<Vec<u8>, String> {
        let path = self.checked(value)?;
        let (directory, name) = self.parent(&path, false)?;
        let mut options = OpenOptions::new();
        options.read(true).follow(FollowSymlinks::No).nonblock(true);
        let file = directory
            .open_with(&name, &options)
            .map_err(|_| "The task file could not be opened safely.".to_string())?;
        let metadata = file.metadata().map_err(|error| error.to_string())?;
        if !metadata.is_file() {
            return Err("Read a regular file.".into());
        }
        if metadata.len() > max_bytes {
            return Err("The file is too large to read.".into());
        }
        let mut bytes = Vec::new();
        file.take(max_bytes + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "The task file could not be read.".to_string())?;
        if bytes.len() as u64 > max_bytes {
            return Err("The file is too large to read.".into());
        }
        Ok(bytes)
    }

    pub fn read(&self, value: &str) -> Result<String, String> {
        let path = self.checked(value)?;
        let (directory, name) = self.parent(&path, false)?;
        let mut options = OpenOptions::new();
        options.read(true).follow(FollowSymlinks::No).nonblock(true);
        let file = directory
            .open_with(&name, &options)
            .map_err(|_| "The task file could not be opened safely.".to_string())?;
        let metadata = file.metadata().map_err(|error| error.to_string())?;
        if !metadata.is_file() || metadata.len() > MAX_FILE_BYTES as u64 {
            return Err("Read a regular text file no larger than 1 MiB.".into());
        }
        let mut bytes = Vec::new();
        file.take((MAX_FILE_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "The task file could not be read.".to_string())?;
        if bytes.len() > MAX_FILE_BYTES {
            return Err("The task file exceeds the 1 MiB read limit.".into());
        }
        String::from_utf8(bytes).map_err(|_| "This file is not UTF-8 text.".into())
    }

    pub fn write(&self, value: &str, content: &str) -> Result<(), String> {
        if content.len() > MAX_FILE_BYTES {
            return Err("Write no more than 1 MiB in one file operation.".into());
        }
        self.write_bytes(value, content.as_bytes(), MAX_FILE_BYTES)
    }

    pub fn write_bytes(&self, value: &str, content: &[u8], max_bytes: usize) -> Result<(), String> {
        if content.len() > max_bytes {
            return Err("The file is too large to save in the task workspace.".into());
        }
        let path = self.checked(value)?;
        let (directory, name) = self.parent(&path, true)?;
        match directory.symlink_metadata(&name) {
            Ok(metadata) if !metadata.is_file() || metadata.is_symlink() => {
                return Err("The destination must be a regular file, not a link.".into());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("The destination could not be checked: {error}")),
        }
        let staging = format!(".task-write-{:032x}", rand::random::<u128>());
        let mut options = OpenOptions::new();
        options
            .write(true)
            .create_new(true)
            .follow(FollowSymlinks::No);
        let result = (|| {
            let mut file = directory
                .open_with(&staging, &options)
                .map_err(|error| format!("The task file could not be created: {error}"))?;
            file.write_all(content).map_err(|error| error.to_string())?;
            file.sync_all().map_err(|error| error.to_string())?;
            drop(file);
            directory
                .rename(&staging, &directory, &name)
                .map_err(|error| format!("The task file could not be saved: {error}"))?;
            Ok(())
        })();
        if result.is_err() {
            let _ = directory.remove_file(staging);
        }
        result
    }
}

/// The folders an agent may write into that the workspace does not have yet.
const OUTPUT_DIRECTORIES: &[&str] = &[
    "analysis",
    "chapters",
    "checkpoints",
    "figures",
    "logs",
    "models",
    "outputs",
    "references",
    "research",
    "results",
    "review",
    "runs",
    "sections",
    "supplement",
    "supplementary",
];

/// The sandbox an agent runs in: the workspace it may write to, the folders it
/// may only read, and the paths nothing may touch.
pub fn task_sandbox_spec_for(
    owner: &str,
    project: Option<&str>,
    execution_root: &Path,
    allowed_paths: &[String],
    writable_temp: &Path,
    network: bool,
    read_paths: &[PathBuf],
) -> Result<simpleafy_sandbox::SandboxSpec, String> {
    simpleafy_sandbox::prepare_home(writable_temp)?;
    let writable = task_writable_paths(execution_root, allowed_paths)?;
    let root = TaskFiles::open(execution_root, allowed_paths)?.root;
    let mut spec =
        simpleafy_sandbox::SandboxSpec::new(owner, root.clone(), writable_temp.to_path_buf());
    spec.project = project.map(str::to_owned);
    spec.read_only = read_paths.to_vec();
    spec.read_write = writable;
    spec.network = network;
    spec.protected = vec![root.join(".git"), root.join(".simpleafy")];
    Ok(spec)
}

fn outermost(allowed: &[PathBuf]) -> Vec<&Path> {
    let mut sorted: Vec<&Path> = allowed.iter().map(PathBuf::as_path).collect();
    sorted.sort_unstable();
    let mut kept: Vec<&Path> = Vec::new();
    for path in sorted {
        if kept.last().is_some_and(|folder| path.starts_with(folder)) {
            continue;
        }
        kept.push(path);
    }
    kept
}

pub fn task_writable_paths(
    execution_root: &Path,
    allowed_paths: &[String],
) -> Result<Vec<PathBuf>, String> {
    let files = TaskFiles::open(execution_root, allowed_paths)?;
    let mut writable = Vec::new();
    for relative in outermost(&files.allowed) {
        let path = files.root.join(relative);
        let (directory, name) = files.parent(relative, true)?;
        match directory.symlink_metadata(&name) {
            Ok(metadata) if metadata.is_symlink() => {
                return Err("A task command cannot use a writable symbolic link.".into());
            }
            Ok(metadata) if metadata.is_dir() || metadata.is_file() => {}
            Ok(_) => return Err("A task command can only use regular files and folders.".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                if !is_known_folder(relative, &files.allowed) {
                    continue;
                }
                directory
                    .create_dir(&name)
                    .map_err(|error| error.to_string())?;
            }
            Err(error) => return Err(error.to_string()),
        }
        let real = path.canonicalize().map_err(|error| error.to_string())?;
        if !real.starts_with(&files.root) {
            return Err("A task command path left its workspace.".into());
        }
        writable.push(real);
    }
    Ok(writable)
}

fn is_known_folder(relative: &Path, allowed: &[PathBuf]) -> bool {
    relative
        .to_str()
        .is_some_and(|path| OUTPUT_DIRECTORIES.contains(&path))
        || allowed
            .iter()
            .any(|other| other != relative && other.starts_with(relative))
}
