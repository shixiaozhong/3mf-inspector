//! Window icons for NSH's development host as well as the packaged executable.
//! The development host sets its icon on the backing window. The visible
//! app window needs its own icon when the executable has no icon resource.

use std::sync::OnceLock;

use windows_sys::Win32::{
    Foundation::{HWND, LPARAM},
    UI::WindowsAndMessaging::{
        CreateIconFromResourceEx, DestroyIcon, EnumWindows, GetClassNameW, GetSystemMetrics, GetWindowThreadProcessId,
        HICON, ICON_BIG, ICON_SMALL, IsWindowVisible, LR_DEFAULTCOLOR, SM_CXICON, SM_CXSMICON, SendMessageW,
        WM_SETICON,
    },
};

// Win32 requires resource bytes aligned to a DWORD boundary.
#[repr(align(4))]
struct IconData<const N: usize>([u8; N]);
static PNG: IconData<{ include_bytes!("../resources/icon.png").len() }> =
    IconData(*include_bytes!("../resources/icon.png"));

fn create_icon(size: i32) -> Result<HICON, String> {
    // SAFETY: aligned, embedded PNG bytes remain valid throughout this call.
    let icon = unsafe {
        CreateIconFromResourceEx(PNG.0.as_ptr(), PNG.0.len() as u32, 1, 0x0003_0000, size, size, LR_DEFAULTCOLOR)
    };
    if icon.is_null() { Err(format!("Cannot load window icon: {}", std::io::Error::last_os_error())) } else { Ok(icon) }
}

// These two handles must outlive the window. Keep one pair for the process lifetime,
// including TSX hot reloads; Windows releases them when the process ends.
static ICONS: OnceLock<Result<(usize, usize), String>> = OnceLock::new();

pub(super) fn set_icon() -> Result<(), String> {
    let mut window: HWND = std::ptr::null_mut();
    // SAFETY: EnumWindows calls synchronously; the pointer remains live until it returns.
    unsafe { EnumWindows(Some(find_window), &mut window as *mut HWND as LPARAM) };
    if window.is_null() {
        // Headless tests have no native window.
        return Ok(());
    }
    let &(small, large) = ICONS
        .get_or_init(|| {
            // SAFETY: these queries have no pointer arguments.
            let small = create_icon(unsafe { GetSystemMetrics(SM_CXSMICON) })?;
            let large = match create_icon(unsafe { GetSystemMetrics(SM_CXICON) }) {
                Ok(icon) => icon,
                Err(error) => {
                    // SAFETY: this handle was just created and has not been installed.
                    unsafe { DestroyIcon(small) };
                    return Err(error);
                }
            };
            Ok((small as usize, large as usize))
        })
        .as_ref()
        .map_err(Clone::clone)?;
    // SAFETY: the window belongs to this process and both icons live for the process lifetime.
    unsafe {
        SendMessageW(window, WM_SETICON, ICON_SMALL as usize, small as LPARAM);
        SendMessageW(window, WM_SETICON, ICON_BIG as usize, large as LPARAM);
    }
    Ok(())
}

unsafe extern "system" fn find_window(window: HWND, found: LPARAM) -> i32 {
    let mut process = 0;
    let mut class = [0_u16; 32];
    // SAFETY: EnumWindows supplies a window; the output buffers have the stated sizes.
    unsafe {
        GetWindowThreadProcessId(window, &mut process);
        let length = GetClassNameW(window, class.as_mut_ptr(), class.len() as i32);
        if process == std::process::id()
            && IsWindowVisible(window) != 0
            && class[..length as usize].iter().copied().eq("NshWindow".encode_utf16())
        {
            *(found as *mut HWND) = window;
            return 0;
        }
    }
    1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_png_loads_as_small_and_large_windows_icons() {
        for size in [16, 24, 32, 48, 64] {
            let icon = create_icon(size).expect("application PNG must be a valid Windows icon");
            // SAFETY: the test owns this icon and no window uses it.
            assert_ne!(unsafe { DestroyIcon(icon) }, 0);
        }
    }
}
