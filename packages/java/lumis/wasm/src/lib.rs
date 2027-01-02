use lumis::formatter::Formatter;
use lumis::languages::Language;
use lumis::outline::Definition;
use lumis::themes::{self, Theme};
use lumis::{
    BBCodeScopedBuilder, HighlightOptions, HtmlInlineBuilder, HtmlLinkedBuilder, TerminalBuilder,
};
use std::ffi::c_void;
use std::ops::RangeInclusive;
use std::ptr;

// Zero is left unused so an unset formatter is never mistaken for a valid one.
const TERMINAL: i32 = 1;
const HTML_INLINE: i32 = 2;
const HTML_LINKED: i32 = 3;
const BBCODE: i32 = 4;

const OK: u8 = 0;
const ERROR: u8 = 1;

extern "C" {
    fn malloc(size: usize) -> *mut c_void;
    fn free(ptr: *mut c_void);
}

#[no_mangle]
pub extern "C" fn wasm_malloc(size: usize) -> *mut u8 {
    unsafe { malloc(size).cast() }
}

/// # Safety
///
/// `ptr` must come from [`wasm_malloc`] and must not have been freed already.
#[no_mangle]
pub unsafe extern "C" fn wasm_free(ptr: *mut u8) {
    unsafe { free(ptr.cast()) }
}

/// Takes ownership of the four argument buffers and returns `pointer << 32 | length`.
/// An empty language detects the language from the code. The lines to highlight are
/// pairs of little-endian `u32`, the first and last line of each range, and a null
/// `lines_ptr` highlights every line.
///
/// The response's first byte is [`OK`], followed by the highlighted output, or
/// [`ERROR`], followed by a UTF-8 message.
///
/// # Safety
///
/// Each pointer must come from [`wasm_malloc`] and hold its length in initialised bytes.
/// Only `lines_ptr` may be null.
#[no_mangle]
#[allow(clippy::too_many_arguments)] // A buffer crosses as a pointer and a length.
pub unsafe extern "C" fn highlight(
    code_ptr: *mut u8,
    code_len: usize,
    theme_ptr: *mut u8,
    theme_len: usize,
    lang_ptr: *mut u8,
    lang_len: usize,
    lines_ptr: *mut u8,
    lines_len: usize,
    formatter_type: i32,
) -> i64 {
    let code = unsafe { consume_bytes(code_ptr, code_len) };
    let theme_name = unsafe { consume_bytes(theme_ptr, theme_len) };
    let lang = unsafe { consume_bytes(lang_ptr, lang_len) };
    let lines = (!lines_ptr.is_null())
        .then(|| line_ranges(&unsafe { consume_bytes(lines_ptr, lines_len) }));

    let mut response = vec![OK];
    if let Err(message) = render(
        &mut response,
        code,
        theme_name,
        lang,
        lines.as_deref(),
        formatter_type,
    ) {
        response = vec![ERROR];
        response.extend_from_slice(message.as_bytes());
    }
    leak_bytes(&response)
}

fn render(
    output: &mut Vec<u8>,
    code: Vec<u8>,
    theme_name: Vec<u8>,
    lang: Vec<u8>,
    lines: Option<&[RangeInclusive<usize>]>,
    formatter_type: i32,
) -> Result<(), String> {
    let code = utf8(code, "source")?;
    let theme = themes::get(&utf8(theme_name, "theme name")?).map_err(|error| error.to_string())?;
    let lang = utf8(lang, "language")?;
    let language = Language::guess(Some(lang.as_str()).filter(|lang| !lang.is_empty()), &code);
    let formatter = build_formatter(language, theme, formatter_type)
        .ok_or_else(|| format!("invalid formatter type: {formatter_type}"))?;
    let mut options = HighlightOptions::new();
    if let Some(lines) = lines {
        options = options.lines(lines);
    }
    lumis::write_highlight_with_options(output, &code, formatter, options)
        .map_err(|error| error.to_string())
}

fn line_ranges(bytes: &[u8]) -> Vec<RangeInclusive<usize>> {
    let (numbers, _) = bytes.as_chunks();
    let (ranges, _) = numbers.as_chunks();
    let line = |number: &[u8; 4]| u32::from_le_bytes(*number) as usize;
    ranges
        .iter()
        .map(|[first, last]| line(first)..=line(last))
        .collect()
}

fn utf8(bytes: Vec<u8>, what: &str) -> Result<String, String> {
    String::from_utf8(bytes).map_err(|error| format!("{what} is not valid UTF-8: {error}"))
}

/// Takes ownership of both argument buffers and returns `pointer << 32 | length`.
///
/// The response's first byte is [`OK`], followed by what [`encode`] writes for each
/// definition, or [`ERROR`], followed by a UTF-8 message.
///
/// # Safety
///
/// Each pointer must come from [`wasm_malloc`] and hold its length in initialised bytes.
#[no_mangle]
pub unsafe extern "C" fn outline(
    code_ptr: *mut u8,
    code_len: usize,
    lang_ptr: *mut u8,
    lang_len: usize,
) -> i64 {
    let code = unsafe { consume_bytes(code_ptr, code_len) };
    let lang = unsafe { consume_bytes(lang_ptr, lang_len) };

    let mut response = vec![OK];
    match definitions(code, lang) {
        Ok(definitions) => definitions
            .iter()
            .for_each(|definition| encode(&mut response, definition)),
        Err(message) => {
            response = vec![ERROR];
            response.extend_from_slice(message.as_bytes());
        }
    }
    leak_bytes(&response)
}

fn definitions(code: Vec<u8>, lang: Vec<u8>) -> Result<Vec<Definition>, String> {
    let code = utf8(code, "source")?;
    let language = Language::guess(Some(&utf8(lang, "language")?), "");
    lumis::outline(&code, language).map_err(|error| error.to_string())
}

/// Writes the fields in the order `Definition.java` reads them. A number is a
/// little-endian `i32`, a string is its length and then its UTF-8 bytes, and a value
/// that is not there is -1.
fn encode(response: &mut Vec<u8>, definition: &Definition) {
    encode_string(response, Some(&definition.name));
    encode_number(response, Some(definition.name_range.start));
    encode_number(response, Some(definition.name_range.end));
    encode_string(response, Some(definition.kind.as_str()));
    encode_number(response, Some(definition.range.start));
    encode_number(response, Some(definition.range.end));
    encode_number(response, Some(*definition.lines.start()));
    encode_number(response, Some(*definition.lines.end()));
    let doc_lines = definition.doc_lines.as_ref();
    encode_number(response, doc_lines.map(|lines| *lines.start()));
    encode_number(response, doc_lines.map(|lines| *lines.end()));
    encode_number(response, definition.parent);
    encode_string(response, definition.container.as_deref());
    encode_number(response, Some(definition.has_error.into()));
}

fn encode_number(response: &mut Vec<u8>, number: Option<usize>) {
    let number = number.map_or(-1, |number| (number as u32).cast_signed());
    response.extend_from_slice(&number.to_le_bytes());
}

fn encode_string(response: &mut Vec<u8>, string: Option<&str>) {
    encode_number(response, string.map(str::len));
    response.extend_from_slice(string.unwrap_or_default().as_bytes());
}

/// Takes ownership of the argument buffer.
///
/// # Safety
///
/// `lang_ptr` must come from [`wasm_malloc`] and hold `lang_len` initialised bytes.
#[no_mangle]
pub unsafe extern "C" fn has_outline(lang_ptr: *mut u8, lang_len: usize) -> i32 {
    let lang = unsafe { consume_bytes(lang_ptr, lang_len) };
    let language = Language::guess(Some(&String::from_utf8_lossy(&lang)), "");
    lumis::has_outline(language).into()
}

/// Language ids, one per line, as `pointer << 32 | length`.
#[no_mangle]
pub extern "C" fn available_languages() -> i64 {
    let ids: Vec<&str> = lumis::languages::available_languages()
        .iter()
        .map(|language| language.id)
        .collect();
    leak_bytes(ids.join("\n").as_bytes())
}

/// Theme names, one per line, as `pointer << 32 | length`.
#[no_mangle]
pub extern "C" fn available_themes() -> i64 {
    let names: Vec<&str> = themes::available_themes()
        .map(|theme| theme.name.as_str())
        .collect();
    leak_bytes(names.join("\n").as_bytes())
}

fn build_formatter(
    language: Language,
    theme: Theme,
    formatter_type: i32,
) -> Option<Box<dyn Formatter>> {
    let formatter: Box<dyn Formatter> = match formatter_type {
        TERMINAL => Box::new(
            TerminalBuilder::new()
                .language(language)
                .theme(Some(theme))
                .build()
                .expect("terminal formatter"),
        ),
        HTML_INLINE => Box::new(
            HtmlInlineBuilder::new()
                .language(language)
                .theme(Some(theme))
                .build()
                .expect("HTML inline formatter"),
        ),
        HTML_LINKED => Box::new(
            HtmlLinkedBuilder::new()
                .language(language)
                .build()
                .expect("HTML linked formatter"),
        ),
        BBCODE => Box::new(
            BBCodeScopedBuilder::new()
                .language(language)
                .build()
                .expect("BBCode formatter"),
        ),
        _ => return None,
    };
    Some(formatter)
}

fn leak_bytes(bytes: &[u8]) -> i64 {
    let len = bytes.len();
    let ptr = wasm_malloc(len);
    assert!(!ptr.is_null(), "error: allocation failed");
    unsafe { ptr::copy_nonoverlapping(bytes.as_ptr(), ptr, len) };
    (((ptr as usize as u64) << 32) | len as u64).cast_signed()
}

unsafe fn consume_bytes(ptr: *mut u8, len: usize) -> Vec<u8> {
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) }.to_vec();
    unsafe { wasm_free(ptr) };
    bytes
}

// Wizer snapshots the module after this runs, so no grammar is initialised
// and no outline query is compiled at load time.
#[cfg(target_family = "wasm")]
#[export_name = "wizer.initialize"]
pub extern "C" fn initialize() {
    let theme = themes::get("github_dark").expect("github_dark theme");
    for language in Language::iter() {
        for formatter_type in [TERMINAL, HTML_INLINE, HTML_LINKED, BBCODE] {
            if let Some(formatter) = build_formatter(language, theme.clone(), formatter_type) {
                lumis::highlight("", formatter);
            }
        }
        if lumis::has_outline(language) {
            lumis::outline("", language).expect("outline of an empty source");
        }
    }
}
