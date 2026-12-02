#!/usr/bin/env python3
"""
Kraken Native Host
-------------------
Programa nativo (Native Messaging Host) para la extension "Kraken Video
Catcher". Se conecta por stdin/stdout con el navegador, recibe la URL del
m3u8 (+ cabeceras ya capturadas por la extension), descarga y desencripta
los segmentos a una carpeta temporal, pide al usuario donde guardar el MP4
final, lo genera con ffmpeg y borra la carpeta temporal si todo fue bien.

Requisitos: pip install requests pycryptodome
"""
import sys, os, json, struct, re, time, shutil, subprocess, threading, queue, tempfile, math, errno
from urllib.parse import urljoin, urlsplit
from youtube_engine import canonical_youtube, command as youtube_command, monitor as youtube_monitor, YoutubeCancelled

import tkinter as tk
from tkinter import filedialog

try:
    import requests
except ImportError:
    requests = None

try:
    from Crypto.Cipher import AES
    HAS_CRYPTO = True
except ImportError:
    HAS_CRYPTO = False

# Si tu ffmpeg no esta en el PATH, pon aqui la ruta completa, ej:
# FFMPEG_PATH = r"C:\herramientas\ffmpeg\bin\ffmpeg.exe"
FFMPEG_PATH = shutil.which('ffmpeg') or shutil.which('ffmpeg.exe')
FFPROBE_PATH = shutil.which('ffprobe') or shutil.which('ffprobe.exe')
try:
    with open(os.path.join(os.path.dirname(__file__), 'runtime.json'), encoding='utf-8') as runtime_file:
        _runtime = json.load(runtime_file)
    FFMPEG_PATH = FFMPEG_PATH or (_runtime.get('ffmpeg') if os.path.isfile(_runtime.get('ffmpeg') or '') else None)
    FFPROBE_PATH = FFPROBE_PATH or (_runtime.get('ffprobe') if os.path.isfile(_runtime.get('ffprobe') or '') else None)
except (OSError, ValueError, TypeError):
    pass

def valid_duration(value):
    try:
        value = float(value)
        return value if math.isfinite(value) and 0 < value < 1e9 else 0.0
    except (ValueError, TypeError):
        return 0.0


def probe_duration(url, timeout=15):
    # Standard authorized DASH only. Do not copy browser cookies or alter access checks.
    if not FFPROBE_PATH:
        return 0.0
    try:
        result = subprocess.run([FFPROBE_PATH, '-v', 'error', '-show_entries',
                                 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', url],
                                capture_output=True, text=True, timeout=timeout,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        return valid_duration(result.stdout.strip()) if result.returncode == 0 else 0.0
    except (OSError, subprocess.TimeoutExpired):
        return 0.0


def standard_hls_uri(base, value, suffix):
    url = urljoin(base, value)
    a, b = urlsplit(base), urlsplit(url)
    if (b.scheme not in ('http', 'https') or not b.hostname or b.username or b.password
            or (a.scheme, a.netloc) != (b.scheme, b.netloc)
            or not b.path.lower().endswith(suffix)):
        raise RuntimeError('Alternativa nativa: solo HLS estándar del mismo origen.')
    return url


def standard_hls_playlist(text, url):
    lines = [line.strip() for line in text.lstrip('\ufeff').splitlines() if line.strip()]
    if not lines or lines[0] != '#EXTM3U':
        raise RuntimeError('HLS: playlist inválida.')
    if any(re.match(r'^#EXT-X-(?:KEY|SESSION-KEY|MAP|MEDIA|BYTERANGE|DISCONTINUITY|GAP|PART|I-FRAMES-ONLY)(?:[:$]|$)', line) for line in lines):
        raise RuntimeError('Alternativa nativa: solo HLS MPEG-TS estándar, sin cifrar.')
    variants, segments, pending, bandwidth = [], [], None, None
    for line in lines[1:]:
        if line.startswith('#EXT-X-STREAM-INF:'):
            if pending is not None or bandwidth is not None:
                raise RuntimeError('HLS: playlist ambigua.')
            m = re.search(r'(?:[:,])BANDWIDTH=(\d+)', line)
            bandwidth = int(m.group(1)) if m else 0
        elif line.startswith('#EXTINF:'):
            if pending is not None or bandwidth is not None:
                raise RuntimeError('HLS: playlist ambigua.')
            pending = valid_duration(line[8:].split(',')[0])
            if not pending:
                raise RuntimeError('HLS: duración inválida.')
        elif not line.startswith('#'):
            if bandwidth is not None:
                variants.append((bandwidth, standard_hls_uri(url, line, '.m3u8')))
                bandwidth = None
            elif pending is not None:
                segments.append((standard_hls_uri(url, line, '.ts'), pending))
                pending = None
            else:
                raise RuntimeError('HLS: URI sin declaración.')
    if pending is not None or bandwidth is not None or (variants and segments):
        raise RuntimeError('HLS: playlist incompleta o ambigua.')
    if variants:
        return {'variant': max(variants)[1]}
    if not segments or len(segments) > 10000 or '#EXT-X-ENDLIST' not in lines:
        raise RuntimeError('Alternativa nativa: se requiere HLS VOD estándar completo.')
    return {'segments': segments}


def read_standard_hls(url, limit, cancel_event, media=False):
    if requests is None:
        raise RuntimeError('Falta requests; ejecuta install.bat.')
    if cancel_event.is_set():
        raise Cancelled()
    try:
        # No browser credentials, custom headers, redirects or retries.
        with requests.get(url, timeout=(15, 30), stream=True, allow_redirects=False) as response:
            if response.status_code != 200:
                raise RuntimeError(f'HLS: HTTP {response.status_code}; transferencia detenida.')
            mime = response.headers.get('Content-Type', '').split(';')[0].strip().lower()
            if media and mime not in ('video/mp2t', 'application/octet-stream'):
                raise RuntimeError('HLS: tipo de contenido no admitido por la alternativa estándar.')
            data = bytearray()
            for block in response.iter_content(64 * 1024):
                if cancel_event.is_set():
                    raise Cancelled()
                if len(data) + len(block) > limit:
                    raise RuntimeError('HLS: recurso supera el límite permitido.')
                data.extend(block)
            return data
    except requests.RequestException:
        raise RuntimeError('HLS: transferencia interrumpida; no se reintentará automáticamente.') from None


def staging_root():
    base = os.environ.get('LOCALAPPDATA') if os.name == 'nt' else os.environ.get('XDG_CACHE_HOME')
    if not base:
        base = os.path.join(os.path.expanduser('~'), 'AppData', 'Local') if os.name == 'nt' else os.path.join(os.path.expanduser('~'), '.cache')
    path = os.path.join(base, 'KrakenCatcher', 'descargas-temporales')
    os.makedirs(path, exist_ok=True)
    return path


def move_completed(source, target, cancel_event):
    # Use an atomic move on the same volume; otherwise copy to a private sibling
    # and replace the final destination only after the copy succeeds.
    if cancel_event.is_set():
        raise Cancelled()
    try:
        os.replace(source, target)
        return
    except OSError as exc:
        if exc.errno != errno.EXDEV and getattr(exc, 'winerror', None) != 17:
            raise
    fd, pending = tempfile.mkstemp(prefix='.kraken-', suffix='.part', dir=os.path.dirname(os.path.abspath(target)))
    try:
        with os.fdopen(fd, 'wb') as out, open(source, 'rb') as src:
            while True:
                if cancel_event.is_set():
                    raise Cancelled()
                block = src.read(1024 * 1024)
                if not block:
                    break
                out.write(block)
            out.flush()
        if cancel_event.is_set():
            raise Cancelled()
        os.replace(pending, target)
        os.unlink(source)
    finally:
        if os.path.exists(pending):
            os.unlink(pending)



class Cancelled(Exception):
    pass


# ───────────────────────── Native messaging stdio ─────────────────────────
_stdout_lock = threading.Lock()

def read_message():
    raw_len = sys.stdin.buffer.read(4)
    if len(raw_len) < 4:
        return None
    msg_len = struct.unpack('<I', raw_len)[0]
    data = b''
    while len(data) < msg_len:
        chunk = sys.stdin.buffer.read(msg_len - len(data))
        if not chunk:
            return None
        data += chunk
    return json.loads(data.decode('utf-8'))

def send_message(obj):
    data = json.dumps(obj).encode('utf-8')
    with _stdout_lock:
        sys.stdout.buffer.write(struct.pack('<I', len(data)))
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()


# ───────────────────────── M3U8 parsing ─────────────────────────
def parse_m3u8(text, base_url):
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    if not lines or lines[0].lstrip('\ufeff') != '#EXTM3U':
        raise RuntimeError('La respuesta no es una playlist HLS válida (#EXTM3U ausente).')
    segments = []
    rejected = {}
    is_master = False
    best_variant = None
    best_bw = -1
    key = None
    pending_dur = None
    for i, line in enumerate(lines):
        if line.startswith('#EXT-X-STREAM-INF'):
            is_master = True
            m = re.search(r'BANDWIDTH=(\d+)', line, re.I)
            bw = int(m.group(1)) if m else 0
            if i + 1 < len(lines) and not lines[i + 1].startswith('#') and bw > best_bw:
                best_bw = bw
                nxt = lines[i + 1]
                best_variant = nxt if nxt.startswith('http') else urljoin(base_url, nxt)
        if line.startswith('#EXT-X-KEY'):
            m_method = re.search(r'METHOD=([^,]+)', line, re.I)
            m_uri = re.search(r'URI="([^"]+)"', line, re.I)
            m_iv = re.search(r'IV=(0[xX][0-9a-fA-F]+)', line, re.I)
            method = m_method.group(1) if m_method else None
            if method and method.upper() != 'NONE' and m_uri:
                key = {'method': method, 'uri': m_uri.group(1), 'iv': m_iv.group(1) if m_iv else None}
        if line.startswith('#EXTINF'):
            m = re.search(r'#EXTINF:([\d.]+)', line)
            pending_dur = float(m.group(1)) if m else None
        if not line.startswith('#') and pending_dur is not None:
            ext = urlsplit(line).path.lower()
            if any(ext.endswith(e) for e in ('.ts', '.aac', '.mp4', '.m4s', '.m4a', '.fmp4')):
                url = line if line.startswith('http') else urljoin(base_url, line)
                segments.append({'url': url, 'duration': pending_dur})
            else:
                suffix = os.path.splitext(ext)[1] or '(sin extensión)'
                suffix = re.sub(r'[^a-z0-9.() -]', '?', suffix)[:24]
                rejected[suffix] = rejected.get(suffix, 0) + 1
            pending_dur = None
    return {'rejected': rejected, 'is_master': is_master, 'best_variant': best_variant, 'segments': segments, 'key': key}


def pkcs7_unpad(data):
    """Cada segmento HLS-AES128 va paddeado independientemente (PKCS7).
    Si no lo quitamos, quedan bytes de relleno en cada empalme de segmento
    y el .ts resultante sale corrupto."""
    if not data:
        return data
    pad_len = data[-1]
    if 1 <= pad_len <= 16 and data[-pad_len:] == bytes([pad_len]) * pad_len:
        return data[:-pad_len]
    return data


def safe_name(s):
    s = re.sub(r'[\\/:*?"<>|]', '_', s or 'video').strip()
    return s[:80] or 'video'


# ───────────────────────── App ─────────────────────────
class KrakenHostApp:
    def __init__(self):
        self.root = tk.Tk()
        self.root.withdraw()  # Background host: only the final save dialog is visible.
        self.root.title('Kraken Video Catcher')
        self.root.protocol('WM_DELETE_WINDOW', self.on_close)

        self.ui_queue = queue.Queue()
        self.save_path_queues = {}   # jobId -> queue.Queue() de 1 elemento
        self.cancel_events = {}      # jobId -> threading.Event()
        self.last_dir = os.path.join(os.path.expanduser('~'), 'Downloads')
        if not os.path.isdir(self.last_dir):
            self.last_dir = os.path.expanduser('~')

        self.root.after(80, self.poll_queue)
        threading.Thread(target=self.stdin_loop, daemon=True).start()

    # -------- helpers thread-safe (llamados desde hilos worker) --------
    def log_line(self, text):
        # Never write diagnostics to stdout (reserved for Native Messaging).
        # User-facing status is delivered by protocol messages, not a local UI.
        pass

    def update_progress(self, job_id, loaded, total, status_text):
        pass  # The worker already sends progress to the extension.

    def job_finished(self, job_id, ok, message=''):
        pass  # DONE / ERROR / CANCELLED are delivered to the extension.

    def request_save_path(self, job_id, suggested_name):
        """Bloquea el hilo worker hasta que el usuario elige ruta en el hilo principal (Tk)."""
        q = queue.Queue()
        self.save_path_queues[job_id] = q
        self.ui_queue.put(('ask_save_path', job_id, suggested_name))
        return q.get()

    # -------- bucle del hilo principal (Tk) --------
    def poll_queue(self):
        try:
            while True:
                item = self.ui_queue.get_nowait()
                kind = item[0]
                if kind == 'shutdown':
                    for ev in list(self.cancel_events.values()):
                        ev.set()
                    for q in list(self.save_path_queues.values()):
                        q.put(None)
                    self.root.after(800, self.root.destroy)
                    return
                if kind == 'ask_save_path':
                    _, job_id, suggested_name = item
                    path = None
                    try:
                        if not self.cancel_events.get(job_id, threading.Event()).is_set():
                            # Keep the owner withdrawn. The OS save dialog is the only
                            # visible native window. Topmost is scoped to the dialog.
                            self.root.attributes('-topmost', True)
                            suggested_name = self._unique_name(self.last_dir, suggested_name)
                            path = filedialog.asksaveasfilename(
                                parent=self.root,
                                title='Kraken - Guardar vídeo',
                                defaultextension='.mp4',
                                initialdir=self.last_dir or None,
                                initialfile=suggested_name,
                                filetypes=[('Vídeo MP4', '*.mp4'), ('Todos los archivos', '*.*')],
                            )
                    except tk.TclError:
                        path = None
                    finally:
                        try:
                            self.root.attributes('-topmost', False)
                        except tk.TclError:
                            pass
                        if path:
                            self.last_dir = os.path.dirname(path)
                        q = self.save_path_queues.pop(job_id, None)
                        if q:
                            q.put(path or None)
        except queue.Empty:
            pass
        self.root.after(80, self.poll_queue)

    @staticmethod
    def _unique_name(directory, filename):
        """Si ya existe un archivo con ese nombre en `directory`, sugiere uno libre
        (video.mp4 -> video (1).mp4 -> video (2).mp4...) para no chocar de entrada
        con el dialogo nativo de 'reemplazar archivo', que es el que se queda
        escondido detras de otras ventanas."""
        if not directory or not os.path.isdir(directory):
            return filename
        candidate = filename
        base, ext = os.path.splitext(filename)
        n = 1
        while os.path.exists(os.path.join(directory, candidate)):
            candidate = f'{base} ({n}){ext}'
            n += 1
        return candidate

    # -------- hilo que lee Native Messaging de stdin --------
    def stdin_loop(self):
        while True:
            try:
                msg = read_message()
            except Exception:
                break
            if msg is None:
                break
            mtype = msg.get('type')
            if mtype in ('DOWNLOAD_HLS', 'DOWNLOAD_DIRECT', 'DOWNLOAD_DASH', 'DOWNLOAD_HLS_STANDARD_TS', 'DOWNLOAD_YOUTUBE'):
                job_id = msg['jobId']
                ev = threading.Event()
                self.cancel_events[job_id] = ev
                threading.Thread(target=self.run_job, args=(msg, ev), daemon=True).start()
            elif mtype == 'CANCEL':
                ev = self.cancel_events.get(msg.get('jobId'))
                if ev:
                    ev.set()
            elif mtype == 'PING':
                send_message({'type': 'PONG'})
        self.log_line('Desconectado de la extensión, cerrando...')
        self.ui_queue.put(('shutdown',))

    # -------- worker: despacha segun tipo --------
    def run_job(self, msg, cancel_event):
        job_id = msg['jobId']
        try:
            if msg.get('type') == 'DOWNLOAD_HLS':
                self.download_and_mux(msg, cancel_event)
            elif msg.get('type') == 'DOWNLOAD_DASH':
                self.download_dash(msg, cancel_event)
            elif msg.get('type') == 'DOWNLOAD_HLS_STANDARD_TS':
                self.download_standard_ts(msg, cancel_event)
            elif msg.get('type') == 'DOWNLOAD_YOUTUBE':
                self.download_youtube(msg, cancel_event)
            else:
                self.download_direct(msg, cancel_event)
        except Cancelled:
            send_message({'type': 'CANCELLED', 'jobId': job_id})
            self.job_finished(job_id, False, 'Cancelado')
        except Exception as e:
            send_message({'type': 'ERROR', 'jobId': job_id, 'message': str(e)})
            self.job_finished(job_id, False, str(e))
        finally:
            self.cancel_events.pop(job_id, None)

    # -------- HLS: descarga + desencripta + mux con ffmpeg --------
    def download_and_mux(self, msg, cancel_event):
        job_id = msg['jobId']
        m3u8_url = msg['m3u8Url']
        headers = msg.get('headers') or {}
        filename = msg.get('filename') or 'video'

        def progress(loaded, total, status):
            send_message({'type': 'PROGRESS', 'jobId': job_id, 'loaded': loaded, 'total': total, 'statusText': status})
            self.update_progress(job_id, loaded, total, status)

        if requests is None:
            raise RuntimeError('Falta "requests" (pip install requests pycryptodome)')

        sess = requests.Session()
        sess.headers.update({k: v for k, v in headers.items() if v})

        progress(0, 0, 'Leyendo playlist...')
        r1 = sess.get(m3u8_url, timeout=20)
        if not r1.ok:
            raise RuntimeError(f'HTTP {r1.status_code} al leer playlist principal')
        parsed = parse_m3u8(r1.text, r1.url)
        variant_url = m3u8_url

        if parsed['is_master']:
            if not parsed['best_variant']:
                raise RuntimeError('Master sin variantes')
            variant_url = parsed['best_variant']
            r2 = sess.get(variant_url, timeout=20)
            if not r2.ok:
                raise RuntimeError(f'HTTP {r2.status_code} al leer variante HLS')
            variant_url = r2.url
            parsed = parse_m3u8(r2.text, variant_url)

        segments = parsed['segments']
        if parsed['rejected']:
            detail = ', '.join(f'{ext}: {count}' for ext, count in sorted(parsed['rejected'].items()))
            self.log_line(f'HLS: {len(segments)} segmentos compatibles; rechazados: {detail}')
            raise RuntimeError(f'HLS: segmentos no compatibles ({detail}). No se ha descargado contenido parcial.')
        if not segments:
            raise RuntimeError('Playlist HLS válida, pero sin segmentos EXTINF compatibles.')
        total = len(segments)
        progress(0, total, f'0 / {total} segmentos')

        key_bytes, iv_template = None, None
        if parsed['key']:
            key_uri = parsed['key']['uri']
            key_url = key_uri if key_uri.startswith('http') else urljoin(variant_url, key_uri)
            kr = sess.get(key_url, timeout=20); kr.raise_for_status()
            key_bytes = kr.content
            if parsed['key']['iv']:
                iv_template = bytes.fromhex(parsed['key']['iv'][2:].zfill(32))
            if not HAS_CRYPTO:
                raise RuntimeError('Stream cifrado y falta pycryptodome (pip install pycryptodome)')

        tmp_dir = os.path.join(tempfile.gettempdir(), 'KrakenCatcher', f'{safe_name(filename)}_{job_id}')
        os.makedirs(tmp_dir, exist_ok=True)
        merged_path = os.path.join(tmp_dir, 'merged.ts')

        with open(merged_path, 'wb') as out_f:
            for i, seg in enumerate(segments):
                if cancel_event.is_set():
                    raise Cancelled()
                data, last_err = None, None
                for attempt in range(3):
                    try:
                        resp = sess.get(seg['url'], timeout=30); resp.raise_for_status()
                        data = resp.content
                        break
                    except Exception as e:
                        last_err = e
                        if attempt < 2:
                            time.sleep(0.8 * (attempt + 1))
                if data is None:
                    raise RuntimeError(f'Segmento {i + 1}: {last_err}')

                if key_bytes:
                    iv = iv_template if iv_template else i.to_bytes(16, 'big')
                    data = pkcs7_unpad(AES.new(key_bytes, AES.MODE_CBC, iv).decrypt(data))

                out_f.write(data)
                progress(i + 1, total, f'{i + 1}/{total} segmentos')

        progress(total, total, 'Elige dónde guardar el MP4...')
        suggested = safe_name(filename).rsplit('.', 1)[0] + '.mp4'
        save_path = self.request_save_path(job_id, suggested)
        if not save_path:
            raise Cancelled()

        total_duration = sum((s.get('duration') or 0) for s in segments) or None

        if FFMPEG_PATH:
            self.run_ffmpeg_with_progress(merged_path, save_path, total_duration, progress)
            final_path = save_path
        else:
            final_path = os.path.splitext(save_path)[0] + '.ts'
            shutil.move(merged_path, final_path)

        send_message({'type': 'DONE', 'jobId': job_id, 'outputPath': final_path})
        self.job_finished(job_id, True, f'Guardado: {final_path}')

        # Solo se borra la carpeta temporal si TODO fue bien
        shutil.rmtree(tmp_dir, ignore_errors=True)

    @staticmethod
    def _fmt_time(secs):
        secs = int(secs or 0)
        h, rem = divmod(secs, 3600)
        m, s = divmod(rem, 60)
        return f'{h:d}:{m:02d}:{s:02d}' if h else f'{m:d}:{s:02d}'

    def run_ffmpeg_with_progress(self, input_path, output_path, total_duration, progress_cb):
        """Lanza ffmpeg con -progress pipe:1 -nostats para tener % real en vez de
        quedarnos a ciegas con subprocess.run(capture_output=True) (que además
        es lo que abría la consola vacía: al no leer nada hasta el final, Windows
        deja la ventana del proceso hijo visible y colgando)."""
        cmd = [FFMPEG_PATH, '-y', '-i', input_path, '-c', 'copy',
               '-progress', 'pipe:1', '-nostats', output_path]
        creationflags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0

        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 text=True, bufsize=1, creationflags=creationflags)

        STALL_SECONDS = 90
        last_progress_at = time.time()
        out_time_secs = 0

        try:
            while True:
                line = proc.stdout.readline()
                if line == '' and proc.poll() is not None:
                    break
                if not line:
                    if time.time() - last_progress_at > STALL_SECONDS:
                        proc.kill()
                        raise RuntimeError(
                            f'ffmpeg no ha dado señales de vida en {STALL_SECONDS}s — '
                            f'lo he detenido. El .ts original sigue en {os.path.dirname(input_path)} '
                            f'por si quieres muxearlo tú a mano.')
                    continue
                line = line.strip()
                if line.startswith('out_time_ms='):
                    try:
                        out_time_secs = int(line.split('=', 1)[1]) / 1_000_000
                    except ValueError:
                        pass
                    if total_duration:
                        pct = max(0, min(99, int(out_time_secs * 100 / total_duration)))
                        progress_cb(pct, 100,
                                    f'Generando MP4... {pct}% ({self._fmt_time(out_time_secs)} / {self._fmt_time(total_duration)})')
                    else:
                        progress_cb(0, 0, f'Generando MP4... {self._fmt_time(out_time_secs)} procesados')
                    last_progress_at = time.time()
                elif line == 'progress=end':
                    break

            try:
                _, stderr_data = proc.communicate(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                stderr_data = ''

            if proc.returncode not in (0, None):
                raise RuntimeError('ffmpeg falló: ' + (stderr_data or '')[-500:])

            progress_cb(100, 100, '¡MP4 generado!')
        finally:
            if proc.poll() is None:
                proc.kill()

    def download_standard_ts(self, msg, cancel_event):
        """Standard clear HLS VOD fallback for missing local WASM demuxer."""
        job_id = msg['jobId']
        if not FFMPEG_PATH:
            raise RuntimeError('HLS necesita FFmpeg nativo instalado.')
        url = msg['url']
        standard_hls_uri(url, url, '.m3u8')
        filename = re.sub(r'\.(?:mp4|m3u8|mkv|ts)$', '', safe_name(msg.get('filename') or 'video'), flags=re.I) + '.mp4'

        def progress(loaded, total, status, unit='media_seconds', eta=None, speed=None):
            send_message({'type': 'PROGRESS', 'jobId': job_id, 'loaded': loaded, 'total': total,
                          'statusText': status, 'unit': unit, 'etaSeconds': eta, 'mediaSpeed': speed})
            self.update_progress(job_id, loaded, total, status)

        progress(0, 0, 'Comprobando HLS estándar...')
        def manifest(u):
            return standard_hls_playlist(read_standard_hls(u, 2 * 1024 * 1024, cancel_event).decode('utf-8-sig'), u)
        plan = manifest(url)
        if 'variant' in plan:
            plan = manifest(plan['variant'])
        segments = plan.get('segments')
        if not segments:
            raise RuntimeError('HLS: variante anidada no compatible.')
        total = sum(d for _, d in segments)
        progress(0, total, 'Descargando HLS estándar (FFmpeg nativo)')
        flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
        with tempfile.TemporaryDirectory(prefix='hls-standard-', dir=staging_root()) as tmp:
            source, staged = os.path.join(tmp, 'input.ts'), os.path.join(tmp, 'video.mp4')
            loaded, start = 0.0, time.monotonic()
            with open(source, 'wb') as out:
                for index, (segment, duration) in enumerate(segments, 1):
                    data = read_standard_hls(segment, 64 * 1024 * 1024, cancel_event, media=True)
                    if len(data) < 564 or len(data) % 188 or any(data[i] != 0x47 for i in range(0, len(data), 188)):
                        raise RuntimeError(f'HLS: segmento {index} no es MPEG-TS válido.')
                    out.write(data)
                    loaded += duration
                    rate = loaded / max(time.monotonic() - start, .001)
                    progress(min(loaded, total*.98), total, f'HLS estándar: segmento {index}/{len(segments)}', eta=(total-loaded)/rate, speed=rate)
            if cancel_event.is_set():
                raise Cancelled()
            progress(98, 100, 'Generando MP4 con FFmpeg nativo...', unit='percent')
            # Local validated MPEG-TS only, no network protocols in remux.
            cmd = [FFMPEG_PATH, '-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file', '-f', 'mpegts', '-i', source,
                   '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', staged]
            proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
            try:
                while proc.poll() is None:
                    if cancel_event.wait(.2):
                        raise Cancelled()
                if proc.returncode or not os.path.isfile(staged) or not os.path.getsize(staged):
                    raise RuntimeError(f'HLS: FFmpeg no pudo generar MP4 (código {proc.returncode}).')
            finally:
                if proc.poll() is None:
                    proc.kill()
                proc.wait()
            progress(99, 100, 'Vídeo preparado. Elige dónde guardar...', unit='percent')
            target = self.request_save_path(job_id, filename)
            if not target or cancel_event.is_set():
                raise Cancelled()
            move_completed(staged, target, cancel_event)
            send_message({'type': 'DONE', 'jobId': job_id, 'outputPath': target})
            self.job_finished(job_id, True, f'Guardado: {target}')

    # -------- DASH: ffmpeg descarga y combina audio + vídeo --------
    def download_dash(self, msg, cancel_event):
        job_id = msg['jobId']
        if not FFMPEG_PATH:
            raise RuntimeError('DASH necesita ffmpeg instalado y disponible en PATH')
        url = msg['url']
        parsed = urlsplit(url)
        if parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password:
            raise RuntimeError('URL DASH no compatible')
        filename = safe_name(msg.get('filename') or 'video')
        filename = re.sub(r'\.(?:mp4|mpd|mkv|ts)$', '', filename, flags=re.I) + '.mp4'

        def progress(loaded, total, status, eta=None, speed=None, unit='media_seconds'):
            send_message({'type': 'PROGRESS', 'jobId': job_id,
                          'loaded': loaded, 'total': total, 'statusText': status,
                          'unit': unit, 'etaSeconds': eta, 'mediaSpeed': speed})
            self.update_progress(job_id, loaded, total, status)

        duration = valid_duration(msg.get('duration'))
        if not duration:
            progress(0, 0, 'Consultando duración del DASH...')
            duration = probe_duration(url)
        if cancel_event.is_set():
            raise Cancelled()
        flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
        with tempfile.TemporaryDirectory(prefix='dash-', dir=staging_root()) as tmp_dir:
            staged = os.path.join(tmp_dir, 'video.mp4')
            cmd = [FFMPEG_PATH, '-y', '-nostdin', '-progress', 'pipe:1', '-nostats',
                   '-i', url, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', staged]
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                    text=True, bufsize=1, creationflags=flags)
            processed, speed = 0.0, None
            started = time.monotonic()
            stop_watch = threading.Event()
            def watch_cancel():
                while not stop_watch.wait(.2):
                    if cancel_event.is_set():
                        if proc.poll() is None:
                            try: proc.kill()
                            except OSError: pass
                        break
            threading.Thread(target=watch_cancel, daemon=True).start()
            progress(0, duration, 'Descargando y combinando DASH...')
            try:
                for line in proc.stdout:
                    if cancel_event.is_set():
                        raise Cancelled()
                    key, _, value = line.strip().partition('=')
                    if key == 'out_time_us':
                        try: processed = max(processed, int(value) / 1000000)
                        except ValueError: pass
                    elif key == 'speed':
                        speed = valid_duration(value.rstrip('x')) or None
                    elif key == 'progress':
                        elapsed = time.monotonic() - started
                        rate = speed or (processed / elapsed if elapsed > 2 else 0)
                        eta = max(0, (duration - processed) / rate) if duration and rate > 0 else None
                        loaded = min(processed, duration * .99) if duration else processed
                        pct = f'{int(loaded / duration * 100)}% · ' if duration else ''
                        remaining = f' · Restante aprox.: {self._fmt_time(eta)}' if eta is not None else ''
                        progress(loaded, duration, f'{pct}Descargando DASH{remaining}', eta, rate or None)
                rc = proc.wait()
                if cancel_event.is_set():
                    raise Cancelled()
                if rc or not os.path.isfile(staged) or not os.path.getsize(staged):
                    raise RuntimeError(f'ffmpeg no pudo procesar el DASH (código {rc}). Comprueba la compatibilidad y autorización del contenido.')
            finally:
                stop_watch.set()
                if proc.poll() is None:
                    proc.kill()
                proc.wait()
                proc.stdout.close()
            progress(99, 100, '99% · Vídeo preparado. Elige dónde guardar...', unit='percent')
            target = self.request_save_path(job_id, filename)
            if not target or cancel_event.is_set():
                raise Cancelled()
            move_completed(staged, target, cancel_event)
            send_message({'type':'DONE', 'jobId':job_id, 'outputPath':target})
            self.job_finished(job_id, True, f'Guardado: {target}')

    def download_youtube(self, msg, cancel_event):
        job_id=msg['jobId']
        url=canonical_youtube(msg.get('url',''))
        if not url or msg.get('authorized') is not True:
            raise RuntimeError('Confirma que el contenido es propio o autorizado.')
        if not FFMPEG_PATH:
            raise RuntimeError('Falta FFmpeg; ejecuta el instalador de Kraken.')
        try:
            import yt_dlp
        except ImportError:
            raise RuntimeError('Falta yt-dlp; ejecuta el instalador de Kraken.')
        filename=re.sub(r'\.mp4$', '',safe_name(msg.get('filename') or 'video'),flags=re.I)+'.mp4'
        def progress(loaded,total,status,unit='bytes',eta=None):
            send_message({'type':'PROGRESS','jobId':job_id,'loaded':loaded,'total':total,'statusText':status,'unit':unit,'etaSeconds':eta})
        from yt_dlp.version import __version__ as ytdlp_version
        with tempfile.TemporaryDirectory(prefix='youtube-',dir=staging_root()) as tmp:
            staged=os.path.join(tmp,'video.mp4')
            progress(0,0,f'yt-dlp {ytdlp_version}: consultando vídeo público autorizado...')
            current = [0, 0, 'yt-dlp: consultando vídeo', 'bytes', None]
            def on_event(kind, value):
                if kind == 'progress':
                    loaded,total,eta = value
                    current[:] = [min(loaded,int(total*.99)) if total else loaded,total,'yt-dlp: descargando pista multimedia','bytes',eta]
                elif kind == 'merge':
                    current[:] = [98,100,value,'percent',None]
                elif kind == 'status':
                    current[2] = value
                elif kind == 'waiting':
                    progress(current[0],current[1],f'{current[2]} · {value} s transcurridos',current[3],current[4])
                    return
                progress(*current)
            try:
                youtube_monitor(youtube_command(url,os.path.join(tmp,'video.%(ext)s'),FFMPEG_PATH),cancel_event,on_event)
            except YoutubeCancelled:
                raise Cancelled()
            if not os.path.isfile(staged) or not os.path.getsize(staged):
                raise RuntimeError('yt-dlp terminó sin generar un MP4 válido.')
            progress(99,100,'Vídeo preparado. Elige dónde guardar...',unit='percent')
            target=self.request_save_path(job_id,filename)
            if not target or cancel_event.is_set(): raise Cancelled()
            move_completed(staged,target,cancel_event)
            send_message({'type':'DONE','jobId':job_id,'outputPath':target})
            self.job_finished(job_id,True,'Guardado: '+target)

    # -------- archivo directo (no HLS) --------
    def download_direct(self, msg, cancel_event):
        job_id = msg['jobId']
        url = msg['url']
        headers = msg.get('headers') or {}
        filename = msg.get('filename') or 'video.mp4'

        def progress(loaded, total, status):
            send_message({'type': 'PROGRESS', 'jobId': job_id, 'loaded': loaded, 'total': total, 'statusText': status})
            self.update_progress(job_id, loaded, total, status)

        if requests is None:
            raise RuntimeError('Falta "requests" (pip install requests)')

        sess = requests.Session()
        sess.headers.update({k: v for k, v in headers.items() if v})

        tmp_dir = os.path.join(tempfile.gettempdir(), 'KrakenCatcher', f'{safe_name(filename)}_{job_id}')
        os.makedirs(tmp_dir, exist_ok=True)
        tmp_path = os.path.join(tmp_dir, safe_name(filename))

        progress(0, 0, 'Iniciando descarga...')
        with sess.get(url, stream=True, timeout=30) as r:
            r.raise_for_status()
            total = int(r.headers.get('content-length') or 0)
            loaded = 0
            with open(tmp_path, 'wb') as f:
                for chunk in r.iter_content(chunk_size=1024 * 1024):
                    if cancel_event.is_set():
                        raise Cancelled()
                    if chunk:
                        f.write(chunk)
                        loaded += len(chunk)
                        progress(loaded, total, 'Descargando...')

        progress(loaded, loaded, 'Elige dónde guardar...')
        save_path = self.request_save_path(job_id, safe_name(filename))
        if not save_path:
            raise Cancelled()

        shutil.move(tmp_path, save_path)
        send_message({'type': 'DONE', 'jobId': job_id, 'outputPath': save_path})
        self.job_finished(job_id, True, f'Guardado: {save_path}')
        shutil.rmtree(tmp_dir, ignore_errors=True)

    def on_close(self):
        self.root.destroy()

    def run(self):
        self.root.mainloop()


if __name__ == '__main__':
    KrakenHostApp().run()
