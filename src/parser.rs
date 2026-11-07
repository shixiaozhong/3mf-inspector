//! Reads a 3MF project (as Snapmaker Orca, OrcaSlicer and Bambu Studio
//! write it) into a [`Report`]: summary, plates, objects, settings, archive
//! entries and health issues. Pure Rust, no UI: `cargo test` covers it.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, Read, Seek};
use std::path::Path;

use quick_xml::events::{BytesStart, Event};
use quick_xml::reader::Reader;
use serde::Serialize;
use serde_json::Value;
use zip::ZipArchive;

const MODEL_FILE: &str = "3D/3dmodel.model";
const PROJECT_SETTINGS: &str = "Metadata/project_settings.config";
const MODEL_SETTINGS: &str = "Metadata/model_settings.config";
const SLICE_INFO: &str = "Metadata/slice_info.config";

/// The `Application` prefixes of the Orca family: Snapmaker Orca and the slicers its
/// 3MF layout comes from (`bbs_3mf.cpp`).
const ORCA_APPS: &[&str] = &["Snapmaker_Orca", "OrcaSlicer", "BambuStudio"];

/// Part metadata keys that describe the part rather than override a setting.
const PART_INFO_KEYS: &[&str] = &[
    "name",
    "matrix",
    "source_file",
    "source_object_id",
    "source_volume_id",
    "source_offset_x",
    "source_offset_y",
    "source_offset_z",
    "source_in_inches",
    "source_in_meters",
    "mesh_shared",
];

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub path: String,
    pub file_name: String,
    pub file_size: u64,
    pub summary: Summary,
    pub metadata: Vec<Kv>,
    pub plates: Vec<Plate>,
    pub objects: Vec<Object>,
    pub settings: Vec<Setting>,
    pub entries: Vec<Entry>,
    pub issues: Vec<Issue>,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub application: String,
    pub format_version: String,
    pub title: String,
    pub designer: String,
    pub printer: String,
    pub printer_model: String,
    pub process: String,
    pub nozzle: String,
    pub layer_height: String,
    pub filaments: Vec<Filament>,
    pub plate_count: usize,
    pub object_count: usize,
    pub triangle_count: u64,
    pub sliced: bool,
    pub has_project_settings: bool,
    /// Written by an Orca-family slicer, by its `Application` or its `Metadata/*.config`
    /// files: only then are plates, settings and slice results read.
    pub orca_family: bool,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Filament {
    pub index: usize,
    pub preset: String,
    pub kind: String,
    pub color: String,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Kv {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Plate {
    pub index: u32,
    pub name: String,
    pub locked: bool,
    pub thumbnail: Option<String>,
    pub filament_maps: String,
    pub instances: Vec<Instance>,
    pub slice: Option<SliceInfo>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub object_id: u32,
    pub instance_id: u32,
    pub object_name: String,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SliceInfo {
    /// Predicted print time in seconds.
    pub prediction: Option<f64>,
    /// Predicted filament weight in grams.
    pub weight: Option<f64>,
    pub support_used: bool,
    pub outside: bool,
    pub filaments: Vec<SliceFilament>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SliceFilament {
    pub id: String,
    pub kind: String,
    pub color: String,
    pub used_m: String,
    pub used_g: String,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Object {
    pub id: u32,
    pub name: String,
    pub extruder: String,
    pub face_count: u64,
    pub plates: Vec<u32>,
    pub instance_count: usize,
    pub overrides: Vec<Kv>,
    pub parts: Vec<Part>,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub id: u32,
    pub name: String,
    pub subtype: String,
    pub face_count: u64,
    pub matrix: String,
    /// The filament the part prints with (its `extruder`), when it says; not an override.
    pub extruder: String,
    /// What an embossed text part says (PrusaSlicer's `slic3rpe:text`, which Creality Print
    /// and Orca write too).
    pub text: Option<String>,
    /// The settings the part sets for itself.
    pub overrides: Vec<Kv>,
    /// Non-zero mesh repair counters (`edges_fixed`, `facets_reversed`, ...).
    pub repairs: Vec<Kv>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Setting {
    pub key: String,
    /// The value as text: a list's items joined by ", " (what the search matches).
    pub value: String,
    /// A list's items, one per filament or extruder, when it has more than one.
    pub items: Option<Vec<String>>,
    /// What each item is about, when the list says (`different_settings_to_system`'s
    /// "process", "filament 1"…, "printer"); else the items go by number.
    pub item_labels: Option<Vec<String>>,
    /// Where it differs from the system preset: "process", "filament 2", "printer".
    pub changed_in: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub size: u64,
    pub compressed_size: u64,
    pub kind: &'static str,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Error,
    Warning,
    Info,
}

/// A problem found in the project: what kind (`code`) and the values its sentence names
/// (`params`), for the UI to say in its language; `message` says it in English (the JSON report).
#[derive(Debug, Serialize, Clone)]
pub struct Issue {
    pub level: Level,
    pub code: &'static str,
    pub params: BTreeMap<&'static str, String>,
    pub message: String,
}

/// What 3dmodel.model and its sub-models say.
#[derive(Default)]
struct ModelInfo {
    metadata: Vec<Kv>,
    /// Top-level objects of 3D/3dmodel.model by id.
    objects: BTreeMap<u32, ModelObject>,
    build_items: Vec<u32>,
}

#[derive(Default)]
struct ModelObject {
    name: String,
    triangles: u64,
    components: Vec<(Option<String>, u32)>,
}

pub fn inspect(path: &Path) -> Result<Report, String> {
    let file = File::open(path).map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let file_size = file.metadata().map(|m| m.len()).unwrap_or(0);
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|e| format!("not a 3MF (zip) archive: {e}"))?;

    let mut report = Report {
        path: path.display().to_string(),
        file_name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        file_size,
        ..Default::default()
    };
    let mut issues = Vec::new();

    // Archive entries.
    for i in 0..zip.len() {
        if let Ok(entry) = zip.by_index_raw(i) {
            if entry.is_dir() {
                continue;
            }
            let name = entry.name().to_owned();
            report.entries.push(Entry {
                kind: entry_kind(&name),
                size: entry.size(),
                compressed_size: entry.compressed_size(),
                name,
            });
        }
    }
    let names: HashSet<String> = report.entries.iter().map(|e| e.name.clone()).collect();
    for required in ["[Content_Types].xml", "_rels/.rels", MODEL_FILE] {
        if !names.contains(required) {
            issues.push(error(
                "missingFile",
                [("file", required.into())],
                format!("Required file {required} is missing"),
            ));
        }
    }

    // Relationships.
    for rels in ["_rels/.rels", "3D/_rels/3dmodel.model.rels"] {
        if let Some(text) = read_text(&mut zip, rels, &mut issues) {
            for target in rel_targets(&text) {
                let target = target.trim_start_matches('/');
                if !names.contains(target) {
                    let message = format!("{rels} points to {target}, which is not in the archive");
                    let params = [("rels", rels.into()), ("target", target.into())];
                    // A missing thumbnail loses a picture; a missing model loses the project.
                    issues.push(if entry_kind(target) == "image" {
                        warning("relTargetMissing", params, message)
                    } else {
                        error("relTargetMissing", params, message)
                    });
                }
            }
        }
    }

    // Geometry.
    let model = read_model(&mut zip, &names, &mut issues);
    report.metadata = model.metadata.clone();
    let meta = |suffix: &str| {
        model
            .metadata
            .iter()
            .find(|kv| kv.key == suffix || kv.key.ends_with(&format!(":{suffix}")))
            .map(|kv| kv.value.clone())
            .unwrap_or_default()
    };
    report.summary.application = meta("Application");
    report.summary.format_version = meta("3mfVersion");
    report.summary.title = meta("Title");
    report.summary.designer = meta("Designer");
    report.summary.orca_family = ORCA_APPS.iter().any(|a| report.summary.application.starts_with(a))
        || [PROJECT_SETTINGS, MODEL_SETTINGS, SLICE_INFO].iter().any(|f| names.contains(*f));

    // Project settings.
    let project = read_text(&mut zip, PROJECT_SETTINGS, &mut issues);
    let settings: serde_json::Map<String, Value> = match project {
        Some(text) => match serde_json::from_str::<Value>(&text) {
            Ok(Value::Object(map)) => {
                report.summary.has_project_settings = true;
                map
            }
            Ok(_) => {
                issues.push(error(
                    "notJsonObject",
                    [("file", PROJECT_SETTINGS.into())],
                    format!("{PROJECT_SETTINGS} is not a JSON object"),
                ));
                Default::default()
            }
            Err(e) => {
                issues.push(error(
                    "invalidJson",
                    [("file", PROJECT_SETTINGS.into()), ("error", e.to_string())],
                    format!("{PROJECT_SETTINGS} is not valid JSON: {e}"),
                ));
                Default::default()
            }
        },
        None => {
            // Outside the family, `check_consistency` says what is not read.
            if report.summary.orca_family {
                issues.push(info(
                    "geometryOnly",
                    [],
                    "No project settings: a geometry-only 3MF, the slicer applies the current presets".into(),
                ));
            }
            Default::default()
        }
    };
    fill_settings(&mut report, &settings, &mut issues);

    // Objects and plates.
    if let Some(text) = read_text(&mut zip, MODEL_SETTINGS, &mut issues) {
        let text = lenient_xml(&text);
        match roxmltree::Document::parse(&text) {
            Ok(doc) => read_model_settings(&doc, &mut report),
            Err(e) => issues.push(invalid_xml(MODEL_SETTINGS, e.to_string())),
        }
    }
    complete_objects(&mut report, &model, &mut issues);

    // Slice results.
    if let Some(text) = read_text(&mut zip, SLICE_INFO, &mut issues) {
        let text = lenient_xml(&text);
        match roxmltree::Document::parse(&text) {
            Ok(doc) => read_slice_info(&doc, &mut report),
            Err(e) => issues.push(invalid_xml(SLICE_INFO, e.to_string())),
        }
    }

    // Plate thumbnails: the file model_settings names, or plate_<n>.png.
    for plate in &mut report.plates {
        let fallback = format!("Metadata/plate_{}.png", plate.index);
        match plate.thumbnail.take() {
            Some(t) if names.contains(&t) => plate.thumbnail = Some(t),
            Some(t) => {
                let message = format!("Plate {} names thumbnail {t}, which is not in the archive", plate.index);
                issues.push(warning(
                    "plateThumbnailMissing",
                    [("plate", plate.index.to_string()), ("file", t)],
                    message,
                ))
            }
            None => {}
        }
        if plate.thumbnail.is_none() && names.contains(&fallback) {
            plate.thumbnail = Some(fallback);
        }
    }

    check_consistency(&mut report, &mut issues);

    report.summary.plate_count = report.plates.len();
    report.summary.object_count = report.objects.len();
    report.summary.triangle_count = report.objects.iter().map(|o| o.face_count).sum();
    report.summary.sliced =
        report.plates.iter().any(|p| p.slice.as_ref().is_some_and(|s| s.prediction.unwrap_or(0.0) > 0.0))
            || names.iter().any(|n| n.ends_with(".gcode"));

    let mut seen = HashSet::new();
    issues.retain(|i| seen.insert(i.message.clone()));
    issues.sort_by(|a, b| a.level.cmp(&b.level));
    report.issues = issues;
    Ok(report)
}

/// The bytes of one archive entry (a thumbnail).
pub fn read_entry(path: &Path, name: &str) -> Result<Vec<u8>, String> {
    let file = File::open(path).map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
    let mut entry = zip.by_name(name).map_err(|e| format!("{name}: {e}"))?;
    let mut bytes = Vec::with_capacity(entry.size() as usize);
    entry.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes)
}

/// An archive entry's content, for the Files tab's preview pane.
#[derive(Debug, Default)]
pub struct Preview {
    /// Not UTF-8 text (or has NULs): nothing to show, `text` is empty.
    pub binary: bool,
    pub text: String,
    /// "xml" or "json" when the text is one, for highlighting.
    pub language: Option<&'static str>,
    /// Lines that fold, from 0: `(start, end)`, `start` stays visible and
    /// `end` is the last line hidden, so the closing tag or bracket shows
    /// under the fold. What never closes folds to the last line. By start.
    pub folds: Vec<(u32, u32)>,
}

/// Reads entry `name` whole: its text, language and folds, or `binary`.
pub fn preview_entry(path: &Path, name: &str) -> Result<Preview, String> {
    let file = File::open(path).map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
    let mut entry = zip.by_name(name).map_err(|e| format!("{name}: {e}"))?;
    let mut bytes = Vec::with_capacity(entry.size() as usize);
    entry.read_to_end(&mut bytes).map_err(|e| format!("{name}: {e}"))?;
    Ok(preview_bytes(name, bytes))
}

fn preview_bytes(name: &str, bytes: Vec<u8>) -> Preview {
    if bytes[..bytes.len().min(8192)].contains(&0) {
        return Preview { binary: true, ..Preview::default() };
    }
    let Ok(text) = String::from_utf8(bytes) else {
        return Preview { binary: true, ..Preview::default() };
    };
    let language = language_of(name, &text);
    let folds = match language {
        Some("xml") => xml_folds(&text),
        Some("json") => json_folds(&text),
        _ => Vec::new(),
    };
    Preview { binary: false, text, language, folds }
}

/// By extension, else by the first character (`.config` is either).
fn language_of(name: &str, text: &str) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    if [".model", ".rels", ".xml"].iter().any(|e| lower.ends_with(e)) {
        return Some("xml");
    }
    if lower.ends_with(".json") {
        return Some("json");
    }
    match text.trim_start().as_bytes().first() {
        Some(b'{' | b'[') => Some("json"),
        Some(b'<') => Some("xml"),
        _ => None,
    }
}

/// Counts lines as a scan moves forward through a text.
struct Lines<'a> {
    bytes: &'a [u8],
    at: usize,
    line: u32,
}

impl Lines<'_> {
    /// The line of byte `pos` (at or after the last one asked for).
    fn of(&mut self, pos: usize) -> u32 {
        self.line += memchr::memchr_iter(b'\n', &self.bytes[self.at..pos]).count() as u32;
        self.at = pos;
        self.line
    }
}

fn close_fold(open: u32, close: u32, folds: &mut Vec<(u32, u32)>) {
    if close > open + 1 {
        folds.push((open, close - 1));
    }
}

fn finish_folds(open: impl Iterator<Item = u32>, text: &str, mut folds: Vec<(u32, u32)>) -> Vec<(u32, u32)> {
    let last = memchr::memchr_iter(b'\n', text.as_bytes()).count() as u32;
    folds.extend(open.filter(|&line| last > line).map(|line| (line, last)));
    folds.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1)));
    folds
}

/// Elements that span lines, `<a>` to `</a>`; comments, `<?…?>`, `<!…>` and
/// `<a/>` skipped. A closing tag closes the open elements inside it too.
fn xml_folds(text: &str) -> Vec<(u32, u32)> {
    let bytes = text.as_bytes();
    let mut lines = Lines { bytes, at: 0, line: 0 };
    let mut folds = Vec::new();
    let mut stack: Vec<(&[u8], u32)> = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let Some(off) = memchr::memchr(b'<', &bytes[i..]) else {
            break;
        };
        let start = i + off;
        let rest = &bytes[start..];
        if rest.starts_with(b"<!--") {
            i = memchr::memmem::find(&rest[4..], b"-->").map_or(bytes.len(), |e| start + 4 + e + 3);
            continue;
        }
        if rest.starts_with(b"<?") || rest.starts_with(b"<!") {
            i = memchr::memchr(b'>', rest).map_or(bytes.len(), |e| start + e + 1);
            continue;
        }
        let closing = rest.get(1) == Some(&b'/');
        let name_start = start + 1 + closing as usize;
        let name_len = bytes[name_start..]
            .iter()
            .position(|b| b.is_ascii_whitespace() || matches!(b, b'>' | b'/'))
            .unwrap_or(bytes.len() - name_start);
        let name = &bytes[name_start..name_start + name_len];
        // The tag's end, past quoted attribute values.
        let mut j = name_start + name_len;
        let mut quote = None;
        while j < bytes.len() {
            match (quote, bytes[j]) {
                (Some(q), b) if b == q => quote = None,
                (None, b'"' | b'\'') => quote = Some(bytes[j]),
                (None, b'>') => break,
                _ => {}
            }
            j += 1;
        }
        let self_closing = bytes[j - 1] == b'/';
        i = j + 1;
        if name.is_empty() || self_closing {
            continue;
        }
        let line = lines.of(start);
        if !closing {
            stack.push((name, line));
        } else if let Some(at) = stack.iter().rposition(|(n, _)| *n == name) {
            for (_, open) in stack.drain(at..) {
                close_fold(open, line, &mut folds);
            }
        }
    }
    finish_folds(stack.into_iter().map(|(_, line)| line), text, folds)
}

/// Objects and arrays that span lines, `{` to `}` and `[` to `]`, outside strings.
fn json_folds(text: &str) -> Vec<(u32, u32)> {
    let bytes = text.as_bytes();
    let mut lines = Lines { bytes, at: 0, line: 0 };
    let mut folds = Vec::new();
    let mut stack = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => {
                // Past the string: its closing quote is the first not
                // escaped; a string the text cuts off ends with the text.
                let mut j = i + 1;
                loop {
                    match memchr::memchr2(b'"', b'\\', &bytes[j.min(bytes.len())..]) {
                        Some(q) if bytes[j + q] == b'\\' => j += q + 2,
                        Some(q) => break j += q,
                        None => break j = bytes.len(),
                    }
                }
                i = j;
            }
            b'{' | b'[' => stack.push(lines.of(i)),
            b'}' | b']' => {
                if let Some(open) = stack.pop() {
                    close_fold(open, lines.of(i), &mut folds);
                }
            }
            _ => {}
        }
        i += 1;
    }
    finish_folds(stack.into_iter(), text, folds)
}

fn entry_kind(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".model") {
        "model"
    } else if lower.ends_with(".png") || lower.ends_with(".jpg") || lower.ends_with(".jpeg") || lower.ends_with(".webp")
    {
        "image"
    } else if lower.ends_with(".gcode") || lower.ends_with(".gcode.md5") {
        "gcode"
    } else if lower.ends_with(".config")
        || lower.ends_with(".json")
        || lower.ends_with(".xml")
        || lower.ends_with(".rels")
        || lower.ends_with(".txt")
    {
        "config"
    } else {
        "other"
    }
}

fn read_text<R: Read + Seek>(zip: &mut ZipArchive<R>, name: &str, issues: &mut Vec<Issue>) -> Option<String> {
    let mut entry = zip.by_name(name).ok()?;
    let mut text = String::new();
    match entry.read_to_string(&mut text) {
        Ok(_) => Some(text),
        Err(e) => {
            issues.push(error(
                "cannotRead",
                [("file", name.into()), ("error", e.to_string())],
                format!("Cannot read {name}: {e}"),
            ));
            None
        }
    }
}

/// `xml` with a declaration added on its root for each namespace prefix it uses without one,
/// as the slicers read it: their parsers ignore namespaces, and Creality Print writes
/// PrusaSlicer's `slic3rpe:` elements (an embossed text's shape and font) undeclared, which a
/// strict parser rejects whole. Any other error is left for the parse to report.
fn lenient_xml(xml: &str) -> Cow<'_, str> {
    let mut text = Cow::Borrowed(xml);
    for _ in 0..16 {
        let prefix = match roxmltree::Document::parse(&text) {
            Err(roxmltree::Error::UnknownNamespace(prefix, _)) => prefix,
            _ => break,
        };
        let Some(at) = root_name_end(&text) else {
            break;
        };
        let declaration = format!(r#" xmlns:{prefix}="urn:3mf-inspector:undeclared:{prefix}""#);
        text.to_mut().insert_str(at, &declaration);
    }
    text
}

/// Where the root element's name ends in `xml`: past the declaration, comments and doctype.
fn root_name_end(xml: &str) -> Option<usize> {
    let mut from = 0;
    loop {
        let at = from + xml[from..].find('<')?;
        let rest = &xml[at + 1..];
        if rest.starts_with('?') || rest.starts_with('!') {
            from = at + 1;
            continue;
        }
        let len = rest.find(|c: char| c.is_whitespace() || c == '>' || c == '/')?;
        return Some(at + 1 + len);
    }
}

fn rel_targets(xml: &str) -> Vec<String> {
    let xml = lenient_xml(xml);
    let Ok(doc) = roxmltree::Document::parse(&xml) else {
        return Vec::new();
    };
    doc.descendants()
        .filter(|n| n.has_tag_name("Relationship") || n.tag_name().name() == "Relationship")
        .filter_map(|n| n.attribute("Target").map(str::to_owned))
        .collect()
}

fn attr(e: &BytesStart, local: &[u8]) -> Option<String> {
    e.attributes().flatten().find_map(|a| {
        (a.key.local_name().as_ref() == local).then(|| a.unescape_value().map(|v| v.into_owned()).unwrap_or_default())
    })
}

/// Streams 3D/3dmodel.model and the sub-models its components name (they can be
/// tens of MB): metadata, objects, triangle counts and build items.
fn read_model<R: Read + Seek>(zip: &mut ZipArchive<R>, names: &HashSet<String>, issues: &mut Vec<Issue>) -> ModelInfo {
    let mut info = read_main_model(zip, issues);

    // Triangles of the sub-models the components point to.
    let mut sub_counts: HashMap<(String, u32), u64> = HashMap::new();
    let mut sub_files: Vec<String> =
        info.objects.values().flat_map(|o| o.components.iter().filter_map(|(p, _)| p.clone())).collect();
    sub_files.sort();
    sub_files.dedup();
    for file in &sub_files {
        if !names.contains(file) {
            issues.push(error(
                "componentMissing",
                [("file", file.to_string())],
                format!("A component points to {file}, which is not in the archive"),
            ));
            continue;
        }
        for (id, n) in count_triangles(zip, file, issues) {
            sub_counts.insert((file.clone(), id), n);
        }
    }
    let local: HashMap<u32, u64> = info.objects.iter().map(|(id, o)| (*id, o.triangles)).collect();
    for o in info.objects.values_mut() {
        for (path, id) in &o.components {
            o.triangles += match path {
                Some(p) => sub_counts.get(&(p.clone(), *id)).copied().unwrap_or(0),
                None => local.get(id).copied().unwrap_or(0),
            };
        }
    }
    info
}

fn read_main_model<R: Read + Seek>(zip: &mut ZipArchive<R>, issues: &mut Vec<Issue>) -> ModelInfo {
    let mut info = ModelInfo::default();
    let Ok(entry) = zip.by_name(MODEL_FILE) else {
        return info;
    };
    let mut reader = Reader::from_reader(BufReader::new(entry));
    let mut buf = Vec::new();
    let mut current: Option<u32> = None;
    let mut meta_key: Option<String> = None;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => match e.local_name().as_ref() {
                b"metadata" if current.is_none() => {
                    meta_key = attr(&e, b"name");
                    if let Some(key) = &meta_key {
                        info.metadata.push(Kv { key: key.clone(), value: String::new() });
                    }
                }
                b"object" => {
                    let id = attr(&e, b"id").and_then(|v| v.parse().ok()).unwrap_or(0);
                    info.objects
                        .insert(id, ModelObject { name: attr(&e, b"name").unwrap_or_default(), ..Default::default() });
                    current = Some(id);
                }
                b"triangle" => {
                    if let Some(o) = current.and_then(|id| info.objects.get_mut(&id)) {
                        o.triangles += 1;
                    }
                }
                b"component" => {
                    let path = attr(&e, b"path").map(|p| p.trim_start_matches('/').to_owned());
                    let id = attr(&e, b"objectid").and_then(|v| v.parse().ok()).unwrap_or(0);
                    if let Some(o) = current.and_then(|cid| info.objects.get_mut(&cid)) {
                        o.components.push((path, id));
                    }
                }
                b"item" => {
                    if let Some(id) = attr(&e, b"objectid").and_then(|v| v.parse().ok()) {
                        info.build_items.push(id);
                    }
                }
                _ => {}
            },
            Ok(Event::Text(t)) => {
                if meta_key.is_some()
                    && let Some(kv) = info.metadata.last_mut()
                {
                    kv.value.push_str(&t.unescape().map(|v| v.into_owned()).unwrap_or_default());
                }
            }
            Ok(Event::End(e)) => match e.local_name().as_ref() {
                b"metadata" => meta_key = None,
                b"object" => current = None,
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(e) => {
                issues.push(invalid_xml(MODEL_FILE, format!("byte {}: {e}", reader.error_position())));
                break;
            }
            _ => {}
        }
        buf.clear();
    }
    info
}

fn count_triangles<R: Read + Seek>(zip: &mut ZipArchive<R>, file: &str, issues: &mut Vec<Issue>) -> HashMap<u32, u64> {
    let mut counts = HashMap::new();
    let Ok(entry) = zip.by_name(file) else {
        return counts;
    };
    let mut reader = Reader::from_reader(BufReader::new(entry));
    let mut buf = Vec::new();
    let mut current = 0u32;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => match e.local_name().as_ref() {
                b"object" => current = attr(&e, b"id").and_then(|v| v.parse().ok()).unwrap_or(0),
                b"triangle" => *counts.entry(current).or_insert(0) += 1,
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(e) => {
                issues.push(invalid_xml(file, e.to_string()));
                break;
            }
            _ => {}
        }
        buf.clear();
    }
    counts
}

fn display_value(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().map(display_value).collect::<Vec<_>>().join(", "),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

fn string_list(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::Array(items)) => items.iter().map(display_value).collect(),
        Some(Value::String(s)) => vec![s.clone()],
        _ => Vec::new(),
    }
}

fn fill_settings(report: &mut Report, settings: &serde_json::Map<String, Value>, issues: &mut Vec<Issue>) {
    let get = |k: &str| settings.get(k).map(display_value).unwrap_or_default();
    let s = &mut report.summary;
    s.printer = get("printer_settings_id");
    s.printer_model = get("printer_model");
    s.process = get("print_settings_id");
    s.nozzle = get("nozzle_diameter");
    s.layer_height = get("layer_height");

    let presets = string_list(settings.get("filament_settings_id"));
    let colors = string_list(settings.get("filament_colour"));
    let kinds = string_list(settings.get("filament_type"));
    if !settings.is_empty() {
        // Lists the file leaves out are taken from the presets; only the ones it has must agree.
        let lens: Vec<(&str, usize)> = [
            ("filament_settings_id", presets.len()),
            ("filament_colour", colors.len()),
            ("filament_type", kinds.len()),
        ]
        .into_iter()
        .filter(|(k, _)| settings.contains_key(*k))
        .collect();
        let max = lens.iter().map(|(_, n)| *n).max().unwrap_or(0);
        if lens.iter().any(|(_, n)| *n != max) {
            let detail = lens.iter().map(|(k, n)| format!("{k}={n}")).collect::<Vec<_>>().join(", ");
            let message = format!("Filament lists have different lengths ({detail})");
            issues.push(warning("filamentListLengths", [("detail", detail)], message));
        }
        s.filaments = (0..max)
            .map(|i| Filament {
                index: i + 1,
                preset: presets.get(i).cloned().unwrap_or_default(),
                kind: kinds.get(i).cloned().unwrap_or_default(),
                color: colors.get(i).cloned().unwrap_or_default(),
            })
            .collect();
    }

    // different_settings_to_system: [process, filament 1..n, printer], each "a;b;c".
    let diffs = string_list(settings.get("different_settings_to_system"));
    let mut changed: HashMap<String, Vec<String>> = HashMap::new();
    let n = diffs.len();
    for (i, group) in diffs.iter().enumerate() {
        let source = diff_source(i, n);
        for key in group.split(';').map(str::trim).filter(|k| !k.is_empty()) {
            changed.entry(key.to_owned()).or_default().push(source.clone());
        }
    }

    let mut keys: Vec<&String> = settings.keys().collect();
    keys.sort();
    report.settings = keys
        .into_iter()
        .map(|k| Setting {
            key: k.clone(),
            value: display_value(&settings[k]),
            items: match &settings[k] {
                Value::Array(list) if list.len() > 1 => Some(list.iter().map(display_value).collect()),
                _ => None,
            },
            item_labels: match &settings[k] {
                Value::Array(list) if list.len() > 1 && k == "different_settings_to_system" => {
                    Some((0..list.len()).map(|i| diff_source(i, list.len())).collect())
                }
                _ => None,
            },
            changed_in: changed.remove(k).unwrap_or_default(),
        })
        .collect();
    // Keys a slicer leaves out of a project on purpose: the printer's connection, and what
    // belongs to a preset rather than its values (`PresetBundle::full_config` erases them).
    let left_out = |key: &str| {
        key.starts_with("print_host")
            || key.starts_with("printhost_")
            || key.starts_with("compatible_printers")
            || key.starts_with("compatible_prints")
            || key == "inherits"
    };
    for (key, sources) in changed.into_iter().filter(|(k, _)| !left_out(k)) {
        let sources = sources.join(", ");
        let message =
            format!("different_settings_to_system lists {key} ({sources}) but project_settings has no such key");
        issues.push(info("changedKeyMissing", [("key", key), ("sources", sources)], message));
    }
}

/// What item `i` of `n` in `different_settings_to_system` is about: the process first, the
/// printer last, the filaments between.
fn diff_source(i: usize, n: usize) -> String {
    if i == 0 {
        "process".to_owned()
    } else if i + 1 == n {
        "printer".to_owned()
    } else {
        format!("filament {i}")
    }
}

fn meta_kv(node: roxmltree::Node) -> Option<(String, String)> {
    Some((node.attribute("key")?.to_owned(), node.attribute("value").unwrap_or("").to_owned()))
}

fn read_model_settings(doc: &roxmltree::Document, report: &mut Report) {
    let root = doc.root_element();
    for node in root.children().filter(|n| n.is_element()) {
        match node.tag_name().name() {
            "object" => {
                let mut obj =
                    Object { id: node.attribute("id").and_then(|v| v.parse().ok()).unwrap_or(0), ..Default::default() };
                for child in node.children().filter(|n| n.is_element()) {
                    match child.tag_name().name() {
                        "metadata" => {
                            if let Some(fc) = child.attribute("face_count") {
                                obj.face_count = fc.parse().unwrap_or(0);
                            } else if let Some((k, v)) = meta_kv(child) {
                                match k.as_str() {
                                    "name" => obj.name = v,
                                    "extruder" => obj.extruder = v,
                                    _ => obj.overrides.push(Kv { key: k, value: v }),
                                }
                            }
                        }
                        "part" => obj.parts.push(read_part(child)),
                        _ => {}
                    }
                }
                report.objects.push(obj);
            }
            "plate" => {
                let mut plate = Plate::default();
                for child in node.children().filter(|n| n.is_element()) {
                    match child.tag_name().name() {
                        "metadata" => {
                            if let Some((k, v)) = meta_kv(child) {
                                match k.as_str() {
                                    "plater_id" => plate.index = v.parse().unwrap_or(0),
                                    "plater_name" => plate.name = v,
                                    "locked" => plate.locked = v == "true",
                                    "thumbnail_file" if !v.is_empty() => plate.thumbnail = Some(v),
                                    "filament_maps" => plate.filament_maps = v,
                                    _ => {}
                                }
                            }
                        }
                        "model_instance" => {
                            let mut object_id = 0;
                            let mut instance_id = 0;
                            for m in child.children().filter(|n| n.has_tag_name("metadata")) {
                                if let Some((k, v)) = meta_kv(m) {
                                    match k.as_str() {
                                        "object_id" => object_id = v.parse().unwrap_or(0),
                                        "instance_id" => instance_id = v.parse().unwrap_or(0),
                                        _ => {}
                                    }
                                }
                            }
                            plate.instances.push(Instance { object_id, instance_id, object_name: String::new() });
                        }
                        _ => {}
                    }
                }
                report.plates.push(plate);
            }
            _ => {}
        }
    }
}

fn read_part(node: roxmltree::Node) -> Part {
    let mut part = Part {
        id: node.attribute("id").and_then(|v| v.parse().ok()).unwrap_or(0),
        subtype: node.attribute("subtype").unwrap_or("normal_part").to_owned(),
        ..Default::default()
    };
    for child in node.children().filter(|n| n.is_element()) {
        match child.tag_name().name() {
            "metadata" => {
                if let Some((k, v)) = meta_kv(child) {
                    match k.as_str() {
                        "name" => part.name = v,
                        "matrix" => part.matrix = v,
                        "extruder" => part.extruder = v,
                        _ if PART_INFO_KEYS.contains(&k.as_str()) => {}
                        _ => part.overrides.push(Kv { key: k, value: v }),
                    }
                }
            }
            // `slic3rpe:text`, by its local name: the prefix may be declared anyhow, or not at all.
            "text" => part.text = child.attribute("text").map(str::to_owned),
            "mesh_stat" => {
                for a in child.attributes() {
                    if a.name() == "face_count" {
                        part.face_count = a.value().parse().unwrap_or(0);
                    } else if a.value() != "0" {
                        part.repairs.push(Kv { key: a.name().to_owned(), value: a.value().to_owned() });
                    }
                }
            }
            _ => {}
        }
    }
    part
}

/// Joins model_settings objects with the geometry: names, face counts, plates;
/// objects only the geometry knows (a plain 3MF) are added.
fn complete_objects(report: &mut Report, model: &ModelInfo, issues: &mut Vec<Issue>) {
    if report.objects.is_empty() {
        let mut ids: Vec<u32> = model.build_items.clone();
        ids.dedup();
        if ids.is_empty() {
            ids = model.objects.keys().copied().collect();
        }
        for id in ids {
            let mo = model.objects.get(&id);
            report.objects.push(Object {
                id,
                name: mo.map(|o| o.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| format!("Object {id}")),
                face_count: mo.map(|o| o.triangles).unwrap_or(0),
                ..Default::default()
            });
        }
    }

    for obj in &mut report.objects {
        match model.objects.get(&obj.id) {
            Some(mo) => {
                if obj.face_count == 0 {
                    obj.face_count =
                        if mo.triangles > 0 { mo.triangles } else { obj.parts.iter().map(|p| p.face_count).sum() };
                }
                if obj.name.is_empty() {
                    obj.name = mo.name.clone();
                }
            }
            None if !model.objects.is_empty() => issues.push(error(
                "objectNotInModel",
                [("id", obj.id.to_string()), ("object", obj.name.clone())],
                format!("Object {} \"{}\" in model_settings.config is not in 3D/3dmodel.model", obj.id, obj.name),
            )),
            None => {}
        }
        if obj.name.is_empty() {
            obj.name = format!("Object {}", obj.id);
        }
        if let [part] = obj.parts.as_mut_slice()
            && part.face_count == 0
        {
            part.face_count = obj.face_count;
        }
        obj.instance_count = model.build_items.iter().filter(|&&id| id == obj.id).count();
    }

    for item in &model.build_items {
        if !model.objects.contains_key(item) {
            issues.push(error(
                "buildItemMissing",
                [("id", item.to_string())],
                format!("Build item points to object {item}, which is not defined"),
            ));
        }
    }

    let names: HashMap<u32, String> = report.objects.iter().map(|o| (o.id, o.name.clone())).collect();
    for plate in &mut report.plates {
        for inst in &mut plate.instances {
            match names.get(&inst.object_id) {
                Some(n) => inst.object_name = n.clone(),
                None => issues.push(error(
                    "plateObjectMissing",
                    [("plate", plate.index.to_string()), ("id", inst.object_id.to_string())],
                    format!("Plate {} has an instance of object {}, which does not exist", plate.index, inst.object_id),
                )),
            }
        }
    }
    for obj in &mut report.objects {
        let mut plates: Vec<u32> = report
            .plates
            .iter()
            .filter(|p| p.instances.iter().any(|i| i.object_id == obj.id))
            .map(|p| p.index)
            .collect();
        plates.dedup();
        obj.plates = plates;
    }
}

fn read_slice_info(doc: &roxmltree::Document, report: &mut Report) {
    for node in doc.root_element().children().filter(|n| n.has_tag_name("plate")) {
        let mut info = SliceInfo::default();
        let mut index = 0u32;
        for child in node.children().filter(|n| n.is_element()) {
            match child.tag_name().name() {
                "metadata" => {
                    if let Some((k, v)) = meta_kv(child) {
                        match k.as_str() {
                            "index" => index = v.parse().unwrap_or(0),
                            "prediction" => info.prediction = v.parse().ok(),
                            "weight" => info.weight = v.parse().ok(),
                            "support_used" => info.support_used = v == "true",
                            "outside" => info.outside = v == "true",
                            _ => {}
                        }
                    }
                }
                "filament" => info.filaments.push(SliceFilament {
                    id: child.attribute("id").unwrap_or("").to_owned(),
                    kind: child.attribute("type").unwrap_or("").to_owned(),
                    color: child.attribute("color").unwrap_or("").to_owned(),
                    used_m: child.attribute("used_m").unwrap_or("").to_owned(),
                    used_g: child.attribute("used_g").unwrap_or("").to_owned(),
                }),
                "warning" => {
                    if let Some(msg) = child.attribute("msg") {
                        info.warnings.push(msg.to_owned());
                    }
                }
                _ => {}
            }
        }
        if let Some(plate) = report.plates.iter_mut().find(|p| p.index == index) {
            plate.slice = Some(info);
        } else if index > 0 {
            report.plates.push(Plate { index, slice: Some(info), ..Default::default() });
        }
    }
}

fn check_consistency(report: &mut Report, issues: &mut Vec<Issue>) {
    let filaments = report.summary.filaments.len();
    let app = report.summary.application.clone();
    if !report.summary.orca_family {
        let by = if app.is_empty() { "an unnamed application".to_owned() } else { app.clone() };
        issues.push(info(
            "notOrcaFamily",
            [("app", app.clone())],
            format!(
                "Written by {by}, not an Orca-family slicer: only the archive, the geometry and the 3MF checks are read"
            ),
        ));
    } else if !app.is_empty() && !app.starts_with("Snapmaker_Orca") {
        let message = format!("Written by {app}, not Snapmaker Orca: settings may be converted on load");
        issues.push(info("notSnapmakerOrca", [("app", app.clone())], message));
    }

    for obj in &report.objects {
        if filaments > 0 {
            check_extruder(&obj.extruder, filaments, &obj.name, None, issues);
            for part in &obj.parts {
                if let Some(kv) = part.overrides.iter().find(|kv| kv.key == "extruder") {
                    check_extruder(&kv.value, filaments, &obj.name, Some(&part.name), issues);
                }
            }
        }
        for part in &obj.parts {
            if !part.repairs.is_empty() {
                let detail =
                    part.repairs.iter().map(|kv| format!("{} {}", kv.value, kv.key)).collect::<Vec<_>>().join(", ");
                let message = format!("Part \"{}\" of \"{}\" was repaired: {detail}", part.name, obj.name);
                let params = [("part", part.name.clone()), ("object", obj.name.clone()), ("detail", detail)];
                issues.push(warning("partRepaired", params, message));
            }
        }
        if !report.plates.is_empty() && obj.plates.is_empty() {
            let message = format!("Object \"{}\" is not on any plate", obj.name);
            issues.push(info("objectOffPlate", [("object", obj.name.clone())], message));
        }
    }

    for plate in &report.plates {
        if plate.instances.is_empty() && plate.slice.is_none() {
            issues.push(info(
                "plateEmpty",
                [("plate", plate.index.to_string())],
                format!("Plate {} is empty", plate.index),
            ));
        }
        if filaments > 0 && !plate.filament_maps.is_empty() {
            let n = plate.filament_maps.split_whitespace().count();
            if n < filaments {
                let message = format!("Plate {} maps {n} filaments, the project has {filaments}", plate.index);
                let params =
                    [("plate", plate.index.to_string()), ("mapped", n.to_string()), ("count", filaments.to_string())];
                issues.push(warning("plateFilamentMap", params, message));
            }
        }
        if let Some(slice) = &plate.slice {
            if slice.outside {
                let message = format!("Plate {}: toolpaths go outside the bed", plate.index);
                issues.push(error("plateOutsideBed", [("plate", plate.index.to_string())], message));
            }
            for w in &slice.warnings {
                let message = format!("Plate {} slicing warning: {w}", plate.index);
                issues.push(warning(
                    "sliceWarning",
                    [("plate", plate.index.to_string()), ("warning", w.clone())],
                    message,
                ));
            }
        }
    }
}

/// An object's filament (`part` none) or a part's own, when it is past the project's last.
fn check_extruder(value: &str, filaments: usize, object: &str, part: Option<&str>, issues: &mut Vec<Issue>) {
    if let Ok(n) = value.parse::<usize>()
        && n > filaments
    {
        let (filament, count) = (n.to_string(), filaments.to_string());
        issues.push(match part {
            None => error(
                "objectFilamentOutOfRange",
                [("object", object.into()), ("filament", filament), ("count", count)],
                format!("Object \"{object}\" uses filament {n}, the project has {filaments}"),
            ),
            Some(part) => error(
                "partFilamentOutOfRange",
                [("part", part.into()), ("object", object.into()), ("filament", filament), ("count", count)],
                format!("Part \"{part}\" of \"{object}\" uses filament {n}, the project has {filaments}"),
            ),
        });
    }
}

fn invalid_xml(file: &str, detail: String) -> Issue {
    let message = format!("{file} is not valid XML: {detail}");
    error("invalidXml", [("file", file.into()), ("error", detail)], message)
}

fn issue<const N: usize>(
    level: Level,
    code: &'static str,
    params: [(&'static str, String); N],
    message: String,
) -> Issue {
    Issue { level, code, params: params.into_iter().collect(), message }
}
fn error<const N: usize>(code: &'static str, params: [(&'static str, String); N], message: String) -> Issue {
    issue(Level::Error, code, params, message)
}
fn warning<const N: usize>(code: &'static str, params: [(&'static str, String); N], message: String) -> Issue {
    issue(Level::Warning, code, params, message)
}
fn info<const N: usize>(code: &'static str, params: [(&'static str, String); N], message: String) -> Issue {
    issue(Level::Info, code, params, message)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(name: &str) -> Report {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures").join(name);
        inspect(&path).expect("fixture opens")
    }

    #[test]
    fn reads_orca_project() {
        let r = fixture("cube.3mf");
        assert!(r.summary.application.starts_with("Snapmaker_Orca"));
        assert_eq!(r.summary.format_version, "1");
        assert_eq!(r.summary.filaments.len(), 4);
        assert_eq!(r.summary.filaments[0].color, "#008CB3");
        assert_eq!(r.plates.len(), 1);
        assert_eq!(r.objects.len(), 1);
        let cube = &r.objects[0];
        assert_eq!(cube.name, "Cube");
        assert_eq!(cube.plates, vec![1]);
        assert!(cube.face_count > 0, "triangles counted from the sub-model");
        assert_eq!(r.plates[0].instances[0].object_name, "Cube");
        assert!(r.settings.iter().any(|s| s.key == "layer_height" && s.value == "0.2" && s.items.is_none()));
        let colors = r.settings.iter().find(|s| s.key == "filament_colour").unwrap();
        assert_eq!(colors.items.as_ref().map(Vec::len), Some(4), "one item per filament");
        // Written by a test without thumbnails: its .rels and plate still name them.
        let rels: Vec<_> = r.issues.iter().filter(|i| i.message.starts_with("_rels/.rels")).collect();
        assert_eq!(rels.len(), 2, "duplicates merged: {rels:?}");
        assert!(rels.iter().all(|i| i.level == Level::Warning));
        assert!(!r.issues.iter().any(|i| i.level == Level::Error), "{:?}", r.issues);
        assert!(!r.issues.iter().any(|i| i.message.contains("different lengths")));
    }

    #[test]
    fn reads_thumbnails_and_slice_info() {
        let r = fixture("bambu_plate.3mf");
        assert_eq!(r.plates[0].thumbnail.as_deref(), Some("Metadata/plate_1.png"));
        assert!(r.summary.has_project_settings);
        let png = read_entry(Path::new(&r.path), "Metadata/plate_1.png").unwrap();
        assert_eq!(&png[1..4], b"PNG");
        // Written by Bambu Studio: a note says Snapmaker Orca may convert its settings.
        assert!(r.issues.iter().any(|i| i.level == Level::Info
            && i.message
                == "Written by BambuStudio-01.07.03.04, not Snapmaker Orca: settings may be converted on load"));
    }

    #[test]
    fn reads_geometry_only_3mf() {
        let r = fixture("geometry_only.3mf");
        assert!(!r.summary.has_project_settings);
        assert!(!r.objects.is_empty());
        assert!(r.summary.triangle_count > 0);
        assert!(r.issues.iter().any(|i| i.message.contains("geometry-only")));
    }

    #[test]
    fn tells_orca_family_from_other_slicers() {
        assert!(fixture("cube.3mf").summary.orca_family);
        assert!(fixture("geometry_only.3mf").summary.orca_family);
        let r = fixture("prusa_tetra.3mf");
        assert!(!r.summary.orca_family);
        assert_eq!(r.summary.triangle_count, 4, "the geometry is still read");
        let messages: Vec<_> = r.issues.iter().map(|i| i.message.as_str()).collect();
        assert_eq!(
            messages,
            [
                "Written by PrusaSlicer-2.8.1, not an Orca-family slicer: only the archive, the geometry and the 3MF checks are read"
            ]
        );
    }

    #[test]
    fn labels_what_differs_from_system() {
        let r = fixture("cube_changed.3mf");
        let diffs = r.settings.iter().find(|s| s.key == "different_settings_to_system").unwrap();
        assert_eq!(
            diffs.item_labels.as_deref(),
            Some(&["process", "filament 1", "filament 2", "filament 3", "filament 4", "printer"].map(String::from)[..])
        );
        let changed = |key: &str| r.settings.iter().find(|s| s.key == key).unwrap().changed_in.clone();
        assert_eq!(changed("wall_loops"), ["process"]);
        assert_eq!(changed("filament_diameter"), ["filament 1"]);
        assert_eq!(changed("nozzle_diameter"), ["printer"]);
        let colors = r.settings.iter().find(|s| s.key == "filament_colour").unwrap();
        assert!(colors.item_labels.is_none(), "other lists go by number");
    }

    #[test]
    fn a_part_says_its_filament_and_text_apart_from_its_overrides() {
        let xml = r#"<config><object id="1"><metadata key="name" value="Sign"/>
  <part id="1" subtype="normal_part">
    <metadata key="name" value="功 夫"/>
    <metadata key="extruder" value="2"/>
    <metadata key="wall_loops" value="4"/>
    <slic3rpe:text text="功&#xA;夫" style_name="x"/>
  </part>
</object></config>"#;
        let text = lenient_xml(xml);
        let doc = roxmltree::Document::parse(&text).unwrap();
        let mut report = Report::default();
        read_model_settings(&doc, &mut report);
        let part = &report.objects[0].parts[0];
        assert_eq!(part.extruder, "2");
        assert_eq!(part.text.as_deref(), Some("功\n夫"));
        assert_eq!(part.overrides, vec![Kv { key: "wall_loops".into(), value: "4".into() }]);
    }

    #[test]
    fn reads_xml_with_undeclared_prefixes() {
        // As Creality Print writes an embossed text part.
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="5">
    <metadata key="name" value="功 夫"/>
    <metadata key="extruder" value="1"/>
    <slic3rpe:shape scale="2e-05" depth="0.4"/>
    <slic3rpe:text text="功&#xA;夫" other:style="x"/>
  </object>
</config>"#;
        assert!(roxmltree::Document::parse(xml).is_err(), "strict parsing rejects it");
        let text = lenient_xml(xml);
        let doc = roxmltree::Document::parse(&text).expect("declared, it parses");
        let mut report = Report::default();
        read_model_settings(&doc, &mut report);
        assert_eq!(report.objects[0].name, "功 夫");
        assert_eq!(report.objects[0].extruder, "1");
        // Well-formed XML is left as it is; broken XML still fails.
        assert!(matches!(lenient_xml("<a><b/></a>"), Cow::Borrowed(_)));
        assert!(roxmltree::Document::parse(&lenient_xml("<a><b></a>")).is_err());
    }

    #[test]
    fn keys_left_out_of_a_project_on_purpose_are_not_reported_missing() {
        let settings: serde_json::Map<String, Value> = serde_json::from_str(
            r#"{"layer_height": "0.2", "different_settings_to_system": ["layer_height;wall_loops", "compatible_printers", "print_host;printhost_apikey"]}"#,
        )
        .unwrap();
        let (mut report, mut issues) = (Report::default(), Vec::new());
        fill_settings(&mut report, &settings, &mut issues);
        let messages: Vec<_> = issues.iter().map(|i| i.message.as_str()).collect();
        assert_eq!(
            messages,
            ["different_settings_to_system lists wall_loops (process) but project_settings has no such key"]
        );
    }

    #[test]
    fn issue_codes_are_in_both_languages() {
        // Every code an issue is made with, here, and the interface's sentences for them (ui/messages.ts).
        let source = include_str!("parser.rs");
        let messages = include_str!("../ui/messages.ts");
        let mut codes: Vec<&str> = ["error(", "warning(", "info("]
            .iter()
            .flat_map(|call| source.match_indices(call).map(move |(at, _)| &source[at + call.len()..]))
            .filter_map(|rest| rest.trim_start().strip_prefix('"')?.split('"').next())
            .filter(|code| !code.is_empty() && code.chars().all(|c| c.is_ascii_alphanumeric()))
            .collect();
        codes.push("invalidXml");
        codes.sort();
        codes.dedup();
        assert!(codes.len() >= 20, "codes found: {codes:?}");
        // The `issues` of each language: from `  issues: {` to its closing `  },`.
        let sections: Vec<&str> = messages
            .match_indices("\n  issues: {")
            .map(|(at, _)| {
                let rest = &messages[at + 1..];
                &rest[..rest.find("\n  },").unwrap_or(rest.len())]
            })
            .collect();
        assert_eq!(sections.len(), 2, "English and Chinese");
        for code in codes {
            for section in &sections {
                assert!(
                    section.contains(&format!("\n    {code}: (")),
                    "{code} is said in both languages in ui/messages.ts"
                );
            }
        }
    }

    #[test]
    fn rejects_non_zip() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        assert!(inspect(&path).unwrap_err().contains("not a 3MF"));
    }

    #[test]
    fn previews_text_and_binary() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/bambu_plate.3mf");
        let text = preview_entry(&path, "Metadata/project_settings.config").unwrap();
        assert!(!text.binary);
        assert_eq!(text.language, Some("json"));
        assert!(text.text.trim_start().starts_with('{'));
        assert_eq!(text.folds.first().map(|f| f.0), Some(0));
        let model = preview_entry(&path, "3D/3dmodel.model").unwrap();
        assert_eq!(model.language, Some("xml"));
        let png = preview_entry(&path, "Metadata/plate_1.png").unwrap();
        assert!(png.binary && png.text.is_empty());
        assert!(preview_entry(&path, "missing.txt").is_err());
        assert!(preview_bytes("a.txt", vec![b'a', 0xff]).binary);
    }

    #[test]
    fn folds_xml_to_just_above_the_closing_tag() {
        let xml = [
            r#"<?xml version="1.0"?>"#, // 0
            "<model>",                  // 1
            " <resources>",             // 2
            "  <vertices>",             // 3
            r#"   <vertex x="1"/>"#,    // 4
            r#"   <vertex x="a>b"/>"#,  // 5
            "  </vertices>",            // 6
            "  <!-- <ignored> -->",     // 7
            " </resources>",            // 8
            " <build>",                 // 9  never closed: folds to the end
            "  <item/>",                // 10
        ]
        .join("\n");
        assert_eq!(xml_folds(&xml), vec![(1, 10), (2, 7), (3, 5), (9, 10)]);
    }

    #[test]
    fn folds_json_to_just_above_the_closing_bracket() {
        let json = ["{", r#"  "a": ["#, r#"    "x]{\"","#, r#"    "y""#, "  ],", r#"  "b": "1""#, "}"].join("\n");
        assert_eq!(json_folds(&json), vec![(0, 5), (1, 3)]);
    }

    #[test]
    fn folds_json_cut_inside_a_string() {
        // A backslash, or an opening quote, as the text's last character.
        assert_eq!(json_folds("{\n\"a\\"), vec![(0, 1)]);
        assert_eq!(json_folds("{\n\"a"), vec![(0, 1)]);
        assert_eq!(json_folds("[\n\"x\"\n]\n\""), vec![(0, 1)]);
    }
}
