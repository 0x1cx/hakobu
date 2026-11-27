use std::time::{Duration, Instant};
use tauri::WebviewWindow;

// Moves and resizes in one call. Setting the size and the position one after
// the other shows a frame in between, which reads as a sideways jitter.
#[cfg(windows)]
fn set_bounds(win: &WebviewWindow, x: i32, y: i32, w: i32, h: i32, _border: (i32, i32)) {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn SetWindowPos(hwnd: *mut std::ffi::c_void, after: *mut std::ffi::c_void, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
    }
    const NO_Z_ORDER_NO_ACTIVATE: u32 = 0x0004 | 0x0010;
    if let Ok(hwnd) = win.hwnd() {
        unsafe { SetWindowPos(hwnd.0 as _, std::ptr::null_mut(), x, y, w, h, NO_Z_ORDER_NO_ACTIVATE) };
    }
}

#[cfg(not(windows))]
fn set_bounds(win: &WebviewWindow, x: i32, y: i32, w: i32, h: i32, border: (i32, i32)) {
    let _ = win.set_size(tauri::PhysicalSize::new(w - border.0, h - border.1));
    let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
}

// Waits for the compositor's next frame, so each step lands on its own screen refresh.
// A plain sleep drifts against the refresh and shows as uneven motion.
#[cfg(windows)]
fn next_frame() {
    #[link(name = "dwmapi")]
    unsafe extern "system" {
        fn DwmFlush() -> i32;
    }
    if unsafe { DwmFlush() } != 0 {
        std::thread::sleep(Duration::from_millis(8));
    }
}

#[cfg(not(windows))]
fn next_frame() {
    std::thread::sleep(Duration::from_millis(8));
}

/// Grows or shrinks the window around its center to the given inner size (logical pixels) over `ms`.
#[tauri::command]
pub async fn resize_window(window: WebviewWindow, width: f64, height: f64, ms: u64) {
    let (width, height, ms) = (width.clamp(200.0, 16384.0), height.clamp(200.0, 16384.0), ms.min(2000));
    let (Ok(scale), Ok(pos), Ok(outer), Ok(inner)) = (window.scale_factor(), window.outer_position(), window.outer_size(), window.inner_size()) else {
        return;
    };
    let (w0, h0) = (outer.width as f64, outer.height as f64);
    let (bw, bh) = (w0 - inner.width as f64, h0 - inner.height as f64);
    let (w1, h1) = (width * scale + bw, height * scale + bh);
    let (cx, cy) = ((pos.x as f64 + w0 / 2.0).round() as i32, (pos.y as f64 + h0 / 2.0).round() as i32);
    // The loop blocks on the compositor, so it runs off the async threads.
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let start = Instant::now();
        loop {
            let t = if ms == 0 { 1.0 } else { (start.elapsed().as_secs_f64() * 1000.0 / ms as f64).min(1.0) };
            // Ease in and out: an ease-out alone covers a fifth of the distance in the first frame, which looks like a jump.
            let ease = if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(3) / 2.0 };
            // Whole half-sizes keep the center on the same pixel in every step.
            let half_w = ((w0 + (w1 - w0) * ease) / 2.0).round() as i32;
            let half_h = ((h0 + (h1 - h0) * ease) / 2.0).round() as i32;
            set_bounds(&window, cx - half_w, cy - half_h, half_w * 2, half_h * 2, (bw as i32, bh as i32));
            if t >= 1.0 {
                return;
            }
            next_frame();
        }
    })
    .await;
}
