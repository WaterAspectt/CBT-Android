import os
import sys
import time
import logging
import tempfile
import threading
import mimetypes
import ctypes
from ctypes import wintypes
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import webview


APP_NAME = "CBT-SPENSA-EXAM"


def get_app_data_dir():
    base = os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()
    path = os.path.join(base, APP_NAME)
    os.makedirs(path, exist_ok=True)
    return path


def setup_logging():
    log_path = os.path.join(get_app_data_dir(), "app.log")
    logging.basicConfig(
        filename=log_path,
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        encoding="utf-8",
    )
    return log_path


def show_windows_error(title, message):
    try:
        if sys.platform == "win32":
            ctypes.windll.user32.MessageBoxW(0, str(message), str(title), 0x10)
    except Exception:
        pass


def get_base_dir():
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))


class FastStaticServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class ExamStaticHandler(SimpleHTTPRequestHandler):
    FORCED_MIME = {
        ".html": "text/html; charset=utf-8",
        ".htm": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
        ".ico": "image/x-icon",
        ".woff2": "font/woff2",
    }

    def guess_type(self, path):
        _, ext = os.path.splitext(str(path).lower())
        if ext in self.FORCED_MIME:
            return self.FORCED_MIME[ext]
        return super().guess_type(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def log_message(self, format, *args):
        pass


def start_internal_server(base_dir):
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("application/javascript", ".mjs")
    mimetypes.add_type("text/css", ".css")

    handler = partial(ExamStaticHandler, directory=base_dir)
    server = FastStaticServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.2}, daemon=True)
    thread.start()
    return server, port


# ==============================================================================
# WINDOWS SESSION-SCOPED KIOSK GUARD (ONLY ACTIVE WHILE EXAM IS LOCKED)
# - Blocks OS-escape shortcuts (Win, Alt+Tab, Alt+F4, Alt+Esc, Ctrl+Esc,
#   Ctrl+Shift+Esc, Alt+Space, PrintScreen, F1-F12, Ctrl+W/R/N/T).
# - Keeps exam window topmost & foreground during active exam session.
# - Immediately releases hook & topmost when exam ends or proctor authorizes exit.
# - Never records normal typing keys or touches global Windows registry.
# ==============================================================================
if sys.platform == "win32":
    LRESULT = ctypes.c_ssize_t
    WPARAM = ctypes.c_size_t
    LPARAM = ctypes.c_ssize_t

    WH_KEYBOARD_LL = 13
    WM_KEYDOWN = 0x0100
    WM_SYSKEYDOWN = 0x0104
    WM_QUIT = 0x0012
    LLKHF_ALTDOWN = 0x20

    VK_TAB = 0x09
    VK_CONTROL = 0x11
    VK_ESCAPE = 0x1B
    VK_SPACE = 0x20
    VK_SNAPSHOT = 0x2C
    VK_LWIN = 0x5B
    VK_RWIN = 0x5C
    VK_APPS = 0x5D
    VK_F1 = 0x70
    VK_F4 = 0x73
    VK_F12 = 0x7B
    VK_N = 0x4E
    VK_R = 0x52
    VK_T = 0x54
    VK_W = 0x57

    HWND_TOPMOST = -1
    HWND_NOTOPMOST = -2
    SWP_NOSIZE = 0x0001
    SWP_NOMOVE = 0x0002
    SWP_NOACTIVATE = 0x0010
    SWP_SHOWWINDOW = 0x0040
    SW_RESTORE = 9
    SM_CXSCREEN = 0
    SM_CYSCREEN = 1

    class KBDLLHOOKSTRUCT(ctypes.Structure):
        _fields_ = [
            ("vkCode", wintypes.DWORD),
            ("scanCode", wintypes.DWORD),
            ("flags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ctypes.c_size_t),
        ]

    HOOKPROC = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, WPARAM, LPARAM)
    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, LPARAM)

    _user32 = ctypes.windll.user32
    _kernel32 = ctypes.windll.kernel32

    _user32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOKPROC, wintypes.HINSTANCE, wintypes.DWORD]
    _user32.SetWindowsHookExW.restype = wintypes.HHOOK
    _user32.CallNextHookEx.argtypes = [wintypes.HHOOK, ctypes.c_int, WPARAM, LPARAM]
    _user32.CallNextHookEx.restype = LRESULT
    _user32.UnhookWindowsHookEx.argtypes = [wintypes.HHOOK]
    _user32.UnhookWindowsHookEx.restype = wintypes.BOOL
    _user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
    _user32.GetAsyncKeyState.restype = ctypes.c_short
    _user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
    _user32.GetMessageW.restype = wintypes.BOOL
    _user32.PostThreadMessageW.argtypes = [wintypes.DWORD, wintypes.UINT, WPARAM, LPARAM]
    _user32.PostThreadMessageW.restype = wintypes.BOOL
    _user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
    _user32.SetWindowPos.restype = wintypes.BOOL
    _user32.GetForegroundWindow.restype = wintypes.HWND
    _user32.SetForegroundWindow.argtypes = [wintypes.HWND]
    _user32.SetForegroundWindow.restype = wintypes.BOOL
    _user32.IsIconic.argtypes = [wintypes.HWND]
    _user32.IsIconic.restype = wintypes.BOOL
    _user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    _user32.ShowWindow.restype = wintypes.BOOL
    _user32.IsWindowVisible.argtypes = [wintypes.HWND]
    _user32.IsWindowVisible.restype = wintypes.BOOL
    _user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    _user32.GetWindowThreadProcessId.restype = wintypes.DWORD
    _user32.EnumWindows.argtypes = [WNDENUMPROC, LPARAM]
    _user32.EnumWindows.restype = wintypes.BOOL
    _user32.GetSystemMetrics.argtypes = [ctypes.c_int]
    _user32.GetSystemMetrics.restype = ctypes.c_int
    _kernel32.GetCurrentThreadId.restype = wintypes.DWORD


def find_own_window_hwnd():
    if sys.platform != "win32":
        return None
    target_pid = os.getpid()
    found = []

    def _cb(hwnd, lparam):
        if _user32.IsWindowVisible(hwnd):
            pid = wintypes.DWORD(0)
            _user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            if pid.value == target_pid:
                found.append(hwnd)
                return False
        return True

    try:
        _user32.EnumWindows(WNDENUMPROC(_cb), 0)
    except Exception:
        return None
    return found[0] if found else None


class Win32KioskGuard:
    """Mengelola keyboard hook & topmost watchdog hanya selama sesi ujian terkunci."""

    def __init__(self, is_locked_fn, on_blocked_fn):
        self._is_locked = is_locked_fn
        self._on_blocked = on_blocked_fn
        self._state_lock = threading.Lock()
        self._hook_thread = None
        self._hook_thread_id = None
        self._hook_handle = None
        self._hook_proc_ref = None
        self._stop_event = threading.Event()
        self._fg_thread = None
        self._hwnd = None

    def start(self):
        if sys.platform != "win32":
            return
        with self._state_lock:
            if self._fg_thread is not None:
                return
            self._stop_event.clear()
            self._fg_thread = threading.Thread(target=self._foreground_loop, daemon=True)
            self._fg_thread.start()

    def set_locked(self, locked):
        if sys.platform != "win32":
            return
        if locked:
            self._install_keyboard_hook()
            self._apply_topmost(True)
        else:
            self._uninstall_keyboard_hook()
            self._apply_topmost(False)

    def stop(self):
        if sys.platform != "win32":
            return
        self._stop_event.set()
        self._uninstall_keyboard_hook()
        self._apply_topmost(False)

    def _get_hwnd(self):
        if self._hwnd and _user32.IsWindowVisible(self._hwnd):
            return self._hwnd
        self._hwnd = find_own_window_hwnd()
        return self._hwnd

    def _apply_topmost(self, enable):
        try:
            hwnd = self._get_hwnd()
            if not hwnd:
                return
            if enable:
                w = _user32.GetSystemMetrics(SM_CXSCREEN)
                h = _user32.GetSystemMetrics(SM_CYSCREEN)
                _user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, w, h, SWP_SHOWWINDOW)
                _user32.SetForegroundWindow(hwnd)
            else:
                _user32.SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
        except Exception as exc:
            logging.warning("apply_topmost error: %s", exc)

    def _foreground_loop(self):
        while not self._stop_event.is_set():
            try:
                if self._is_locked():
                    hwnd = self._get_hwnd()
                    if hwnd:
                        if _user32.IsIconic(hwnd):
                            _user32.ShowWindow(hwnd, SW_RESTORE)
                        fg = _user32.GetForegroundWindow()
                        if fg != hwnd:
                            w = _user32.GetSystemMetrics(SM_CXSCREEN)
                            h = _user32.GetSystemMetrics(SM_CYSCREEN)
                            _user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, w, h, SWP_SHOWWINDOW)
                            _user32.SetForegroundWindow(hwnd)
                            self._on_blocked("Berpindah fokus ke aplikasi lain saat ujian berlangsung")
            except Exception as exc:
                logging.debug("foreground_loop warning: %s", exc)
            self._stop_event.wait(0.35)

    def _install_keyboard_hook(self):
        with self._state_lock:
            if self._hook_thread is not None and self._hook_thread.is_alive():
                return
            ready = threading.Event()
            self._hook_thread = threading.Thread(target=self._hook_pump, args=(ready,), daemon=True)
            self._hook_thread.start()
        ready.wait(timeout=1.5)

    def _uninstall_keyboard_hook(self):
        with self._state_lock:
            tid = self._hook_thread_id
            t = self._hook_thread
        if tid:
            try:
                _user32.PostThreadMessageW(tid, WM_QUIT, 0, 0)
            except Exception:
                pass
        if t and t.is_alive() and t is not threading.current_thread():
            t.join(timeout=1.0)
        with self._state_lock:
            self._hook_thread = None
            self._hook_thread_id = None
            self._hook_handle = None
            self._hook_proc_ref = None

    def _hook_pump(self, ready_evt):
        tid = _kernel32.GetCurrentThreadId()
        with self._state_lock:
            self._hook_thread_id = tid

        def _low_level_cb(nCode, wParam, lParam):
            if nCode >= 0 and self._is_locked() and wParam in (WM_KEYDOWN, WM_SYSKEYDOWN):
                try:
                    kb = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
                    vk = int(kb.vkCode)
                    alt_down = bool(kb.flags & LLKHF_ALTDOWN)
                    ctrl_down = bool(_user32.GetAsyncKeyState(VK_CONTROL) & 0x8000)

                    blocked_reason = None
                    if vk in (VK_LWIN, VK_RWIN):
                        blocked_reason = "Menekan tombol Windows (Start Menu / Shortcut OS)"
                    elif alt_down and vk == VK_TAB:
                        blocked_reason = "Menekan Alt+Tab untuk berpindah aplikasi"
                    elif alt_down and vk == VK_F4:
                        blocked_reason = "Menekan Alt+F4 untuk menutup paksa aplikasi"
                    elif alt_down and vk == VK_ESCAPE:
                        blocked_reason = "Menekan Alt+Esc untuk berpindah jendela"
                    elif alt_down and vk == VK_SPACE:
                        blocked_reason = "Menekan Alt+Space (Menu Jendela Sistem)"
                    elif ctrl_down and vk == VK_ESCAPE:
                        blocked_reason = "Menekan Ctrl+Esc / Ctrl+Shift+Esc (Start Menu / Task Manager)"
                    elif vk == VK_SNAPSHOT:
                        blocked_reason = "Menekan PrintScreen (Tangkapan Layar)"
                    elif vk == VK_APPS:
                        blocked_reason = "Menekan tombol Menu Konteks"
                    elif VK_F1 <= vk <= VK_F12:
                        blocked_reason = f"Menekan tombol fungsi F{vk - VK_F1 + 1}"
                    elif ctrl_down and vk in (VK_W, VK_R, VK_N, VK_T):
                        blocked_reason = "Menekan pintasan Ctrl untuk keluar atau memuat ulang"

                    if blocked_reason:
                        self._on_blocked(blocked_reason)
                        return 1
                except Exception:
                    pass
            return _user32.CallNextHookEx(self._hook_handle, nCode, wParam, lParam)

        proc = HOOKPROC(_low_level_cb)
        hook = _user32.SetWindowsHookExW(WH_KEYBOARD_LL, proc, 0, 0)
        with self._state_lock:
            self._hook_proc_ref = proc
            self._hook_handle = hook
        ready_evt.set()

        if not hook:
            logging.warning("Failed to install WH_KEYBOARD_LL hook")
            return

        logging.info("Win32 session keyboard guard activated.")
        msg = wintypes.MSG()
        try:
            while _user32.GetMessageW(ctypes.byref(msg), 0, 0, 0) > 0:
                pass
        finally:
            try:
                _user32.UnhookWindowsHookEx(hook)
            except Exception:
                pass
            logging.info("Win32 session keyboard guard released.")


class ExamGuardAPI:
    def __init__(self):
        self._window = None
        self._kiosk_guard = None
        self._lock = threading.Lock()
        self._closing_requested = False
        # False di menu registrasi & token (bebas keluar), True saat masuk ruang soal ujian
        self.exam_locked = False
        self._last_attempt_ts = 0.0

    def attach_window(self, window):
        self._window = window

    def attach_kiosk_guard(self, guard):
        self._kiosk_guard = guard

    def is_locked(self):
        with self._lock:
            return self.exam_locked

    def get_security_report(self):
        return {
            "platform": "windows-exe",
            "versionName": "6.0",
            "locked": self.is_locked(),
        }

    def set_exam_active(self, active):
        locked = bool(active)
        with self._lock:
            self.exam_locked = locked
        logging.info("set_exam_active -> %s", locked)
        if self._kiosk_guard is not None:
            threading.Thread(
                target=self._kiosk_guard.set_locked,
                args=(locked,),
                daemon=True,
            ).start()
        return {"locked": locked}

    def exit_app(self):
        with self._lock:
            if self.exam_locked:
                return {"ok": False, "reason": "exam_locked"}
            if self._closing_requested:
                return {"ok": True}
            self._closing_requested = True

        if self._kiosk_guard is not None:
            try:
                self._kiosk_guard.stop()
            except Exception:
                pass

        def _delayed_destroy():
            try:
                if self._window is not None:
                    self._window.destroy()
            except Exception as exc:
                logging.exception("Error destroying window: %s", exc)

        timer = threading.Timer(0.12, _delayed_destroy)
        timer.daemon = True
        timer.start()
        return {"ok": True}

    def force_exit_after_done(self):
        return self.exit_app()

    def notify_blocked_close_async(self, reason):
        now = time.monotonic()
        with self._lock:
            if now - self._last_attempt_ts < 1.5:
                return
            self._last_attempt_ts = now

        safe_reason = str(reason).replace("\\", "\\\\").replace("'", "\\'")

        def _worker():
            try:
                if self._window is not None:
                    self._window.evaluate_js(
                        f"window.__spensaNativeAttempt && window.__spensaNativeAttempt('{safe_reason}');"
                    )
            except Exception as exc:
                logging.warning("evaluate_js skipped: %s", exc)

        threading.Thread(target=_worker, daemon=True).start()


def main():
    log_path = setup_logging()
    logging.info("Starting %s desktop client", APP_NAME)

    base_dir = get_base_dir()
    ujian_path = os.path.join(base_dir, "ujian.html")
    if not os.path.isfile(ujian_path):
        msg = f"File aset ujian tidak ditemukan:\n{ujian_path}\n\nPastikan aplikasi dibuild menggunakan build_exe.bat."
        logging.error(msg)
        show_windows_error(APP_NAME, msg)
        sys.exit(1)

    server, port = start_internal_server(base_dir)
    exam_url = f"http://127.0.0.1:{port}/ujian.html"
    storage_dir = os.path.join(get_app_data_dir(), "WebView2Data")
    os.makedirs(storage_dir, exist_ok=True)
    logging.info("Serving %s on %s (storage: %s)", base_dir, exam_url, storage_dir)

    api = ExamGuardAPI()
    kiosk_guard = Win32KioskGuard(api.is_locked, api.notify_blocked_close_async)
    api.attach_kiosk_guard(kiosk_guard)
    kiosk_guard.start()

    window = webview.create_window(
        title="CBT SPENSA-EXAM - SMP Negeri 1 Singaraja",
        url=exam_url,
        js_api=api,
        fullscreen=True,
        resizable=False,
        confirm_close=False,
        background_color="#eef6fb",
    )
    api.attach_window(window)

    def on_closing():
        if api.is_locked():
            api.notify_blocked_close_async(
                "Mencoba menutup aplikasi PC (Alt+F4 / Close) saat ujian berjalan"
            )
            return False
        return True

    window.events.closing += on_closing

    try:
        start_kwargs = {
            "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SpensaCBT-Desktop/6.0",
            "private_mode": False,
            "storage_path": storage_dir,
            "debug": False,
        }
        if sys.platform == "win32":
            start_kwargs["gui"] = "edgechromium"
        webview.start(**start_kwargs)
    except Exception as exc:
        logging.exception("WebView startup failed: %s", exc)
        show_windows_error(
            f"{APP_NAME} - Gagal Membuka Layar Ujian",
            "Aplikasi membutuhkan Microsoft Edge WebView2 Runtime.\n\n"
            "Silakan instal WebView2 Runtime dari Microsoft atau periksa log di:\n"
            f"{log_path}\n\nDetail: {exc}",
        )
        sys.exit(1)
    finally:
        try:
            kiosk_guard.stop()
        except Exception:
            pass
        try:
            server.shutdown()
            server.server_close()
        except Exception:
            pass
        logging.info("%s closed cleanly.", APP_NAME)


if __name__ == "__main__":
    main()
