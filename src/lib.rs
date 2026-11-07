//! The native side of 3MF Inspector: what `App.tsx` imports from
//! `3mf-inspector/native`. Parsing lives in [`parser`]; this file exposes it
//! to TSX. TypeScript declarations are generated into
//! `.nsh/types/3mf-inspector/native.d.ts`.

pub mod parser;
#[cfg(windows)]
mod windows;

use std::path::PathBuf;

use base64::Engine;
use nsh_core::file_dialog::{FileFilter, OpenDialog};
use nsh_core::prelude::*;

#[native_module("3mf-inspector/native")]
fn native(registry: &mut Registry) {
    registry.module::<Inspector>();
}

/// Reads 3MF projects.
#[module]
pub struct Inspector;

#[module]
impl Inspector {
    /// Sets the Windows title-bar and task-switcher icons, including development runs.
    pub fn set_window_icon() -> Result<(), String> {
        #[cfg(windows)]
        windows::set_icon()?;
        Ok(())
    }

    /// Shows the system's open dialog for a .3mf file: its path, or null when cancelled.
    pub async fn pick() -> Result<Option<String>, JsError> {
        let dialog = OpenDialog::files().title("Open a 3MF project").filter(FileFilter::new("3MF project", ["3mf"]));
        let picked = pick_paths(dialog).await.map_err(JsError::Error)?;
        Ok(picked.and_then(|paths| paths.into_iter().next()).map(|p| p.display().to_string()))
    }

    /// Shows the system's open dialog for the two .3mf files to compare (it
    /// takes several): those picked, or null when cancelled.
    pub async fn pick_to_compare() -> Result<Option<Vec<String>>, JsError> {
        let dialog = OpenDialog::files()
            .multiple(true)
            .title("Choose two 3MF projects to compare")
            .button_label("Compare")
            .filter(FileFilter::new("3MF project", ["3mf"]));
        let picked = pick_paths(dialog).await.map_err(JsError::Error)?;
        Ok(picked.map(|paths| paths.into_iter().map(|p| p.display().to_string()).collect()))
    }

    /// `paths` (paths or `file:` URLs) by when they were last modified, the
    /// newest first; those it cannot tell last, the order kept between equals.
    pub fn newest_first(paths: Vec<String>) -> Vec<String> {
        newest_first(paths)
    }

    /// The file to open at launch: the first `.3mf` argument, else `$INSPECT_3MF`.
    pub fn launch_path() -> Option<String> {
        std::env::args()
            .skip(1)
            .find(|a| a.to_ascii_lowercase().ends_with(".3mf"))
            .or_else(|| std::env::var("INSPECT_3MF").ok().filter(|p| !p.is_empty()))
    }

    /// The file to compare the launch file with: the second `.3mf` argument,
    /// else `$INSPECT_3MF_COMPARE`.
    pub fn launch_compare_path() -> Option<String> {
        std::env::args()
            .skip(1)
            .filter(|a| a.to_ascii_lowercase().ends_with(".3mf"))
            .nth(1)
            .or_else(|| std::env::var("INSPECT_3MF_COMPARE").ok().filter(|p| !p.is_empty()))
    }

    /// Those of `paths` (paths or `file:` URLs) that are not files any more:
    /// recent files moved or deleted since.
    pub fn missing(paths: Vec<String>) -> Vec<String> {
        paths.into_iter().filter(|p| !local_path(p).is_file()).collect()
    }

    /// Inspects the 3MF at `path` (a path or a `file:` URL): the report as JSON.
    pub async fn open(path: String) -> Result<String, JsError> {
        let path = local_path(&path);
        blocking(move || {
            parser::inspect(&path).and_then(|report| serde_json::to_string(&report).map_err(|e| e.to_string()))
        })
        .await
        .map_err(|e| JsError::Error(e.to_string()))?
        .map_err(JsError::Error)
    }

    /// Archive entry `entry` of the 3MF at `path`, whole: its text, language
    /// and folds, or `binary` with no text.
    pub async fn preview(path: String, entry: String) -> Result<FilePreview, JsError> {
        let path = local_path(&path);
        let preview = blocking(move || parser::preview_entry(&path, &entry))
            .await
            .map_err(|e| JsError::Error(e.to_string()))?
            .map_err(JsError::Error)?;
        Ok(FilePreview {
            binary: preview.binary,
            text: preview.text,
            language: preview.language.map(str::to_owned),
            folds: preview.folds.into_iter().map(|(start_line, end_line)| Fold { start_line, end_line }).collect(),
        })
    }

    /// An image in the 3MF at `path` as a `data:` URL.
    pub async fn image(path: String, entry: String) -> Result<String, JsError> {
        let path = local_path(&path);
        blocking(move || {
            let bytes = parser::read_entry(&path, &entry)?;
            let mime = match entry.rsplit('.').next().map(str::to_ascii_lowercase).as_deref() {
                Some("jpg" | "jpeg") => "image/jpeg",
                Some("webp") => "image/webp",
                _ => "image/png",
            };
            let data = base64::engine::general_purpose::STANDARD.encode(bytes);
            Ok::<_, String>(format!("data:{mime};base64,{data}"))
        })
        .await
        .map_err(|e| JsError::Error(e.to_string()))?
        .map_err(JsError::Error)
    }
}

/// An archive entry's content (`Inspector.preview`).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct FilePreview {
    /// Not UTF-8 text: nothing to show, `text` is empty.
    pub binary: bool,
    pub text: String,
    /// "xml" or "json", for highlighting.
    pub language: Option<String>,
    /// The ranges that fold, by structure (the editor's `foldRanges`).
    pub folds: Vec<Fold>,
}

/// Lines that fold, from 0: `startLine` stays visible, `endLine` is the last hidden.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Fold {
    pub start_line: u32,
    pub end_line: u32,
}

fn newest_first(paths: Vec<String>) -> Vec<String> {
    let mut dated: Vec<_> =
        paths.into_iter().map(|p| (std::fs::metadata(local_path(&p)).and_then(|m| m.modified()).ok(), p)).collect();
    // `None` sorts before any time: reversed, it goes last. Stable: equals keep their order.
    dated.sort_by_key(|(time, _)| std::cmp::Reverse(*time));
    dated.into_iter().map(|(_, p)| p).collect()
}

/// `file:///a%20b.3mf` or `/a b.3mf` → `/a b.3mf`.
fn local_path(input: &str) -> PathBuf {
    PathBuf::from(url_to_path(input, cfg!(windows)))
}

/// A `file:` URL's path, decoded (`file:///a%20b.3mf` → `/a b.3mf`); anything else as it is. On
/// Windows a drive's URL (`file:///C:/a.3mf`) is `C:\a.3mf` and a share's (`file://nas/s/a.3mf`)
/// `\\nas\s\a.3mf`, with the separators the system's dialog gives, so a file dropped and the same
/// file picked are one recent file.
fn url_to_path(input: &str, windows: bool) -> String {
    let Some(rest) = input.strip_prefix("file://") else {
        return input.to_owned();
    };
    let rest = rest.strip_prefix("localhost").unwrap_or(rest);
    let bytes = rest.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(b) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    let path = String::from_utf8_lossy(&out).into_owned();
    if !windows {
        return path;
    }
    let drive = path.len() >= 3
        && path.as_bytes()[0] == b'/'
        && path.as_bytes()[1].is_ascii_alphabetic()
        && path.as_bytes()[2] == b':';
    let path = if drive {
        path[1..].to_owned()
    } else if path.starts_with('/') {
        path
    } else {
        format!("//{path}")
    };
    path.replace('/', "\\")
}

#[cfg(test)]
mod tests {
    use super::{local_path, newest_first, url_to_path};
    use std::path::PathBuf;
    use std::time::{Duration, SystemTime};

    #[test]
    fn orders_files_newest_first() {
        let dir = std::env::temp_dir().join(format!("3mf-inspector-newest-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let old = dir.join("old.3mf");
        let new = dir.join("new.3mf");
        for (path, age) in [(&old, 3600), (&new, 60)] {
            let file = std::fs::File::create(path).unwrap();
            file.set_modified(SystemTime::now() - Duration::from_secs(age)).unwrap();
        }
        let s = |p: &PathBuf| p.display().to_string();
        let gone = s(&dir.join("gone.3mf"));
        assert_eq!(newest_first(vec![gone.clone(), s(&old), s(&new)]), vec![s(&new), s(&old), gone]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn decodes_file_urls() {
        assert_eq!(local_path("file:///tmp/a%20b.3mf"), PathBuf::from("/tmp/a b.3mf"));
        assert_eq!(local_path("file:///tmp/G%C3%A4r.3mf"), PathBuf::from("/tmp/Gär.3mf"));
        assert_eq!(local_path("/plain/path.3mf"), PathBuf::from("/plain/path.3mf"));
    }

    #[test]
    fn decodes_windows_file_urls() {
        assert_eq!(url_to_path("file:///C:/Users/a/My%20cube.3mf", true), r"C:\Users\a\My cube.3mf");
        assert_eq!(url_to_path("file://localhost/D:/p.3mf", true), r"D:\p.3mf");
        assert_eq!(url_to_path("file://nas/share/p.3mf", true), r"\\nas\share\p.3mf");
        assert_eq!(url_to_path(r"C:\plain\p.3mf", true), r"C:\plain\p.3mf");
        // Elsewhere a URL's path stays as it is.
        assert_eq!(url_to_path("file:///C:/p.3mf", false), "/C:/p.3mf");
    }
}
