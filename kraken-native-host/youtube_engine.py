"""Explicit, authorized public video requests. No session credentials or custom extractors."""
import re, sys, os, queue, threading, time, subprocess
from collections import deque
from urllib.parse import urlsplit, parse_qs

def canonical_youtube(url):
    try:
        u=urlsplit(url)
        if u.scheme!='https' or u.username or u.password or u.port is not None: return None
        if u.hostname in ('www.youtube.com','youtube.com','m.youtube.com') and u.path=='/watch':
            v=parse_qs(u.query).get('v',[''])[0]
        elif u.hostname=='youtu.be': v=u.path.lstrip('/')
        else: return None
        return 'https://www.youtube.com/watch?v='+v if re.fullmatch(r'[A-Za-z0-9_-]{11}',v) else None
    except (ValueError,TypeError): return None

def command(url, output, ffmpeg):
    url=canonical_youtube(url)
    if not url: raise ValueError('URL de vídeo de YouTube no válida')
    # --ignore-config keeps netrc disabled by default. yt-dlp has no --no-netrc flag.
    # No imported user config, browser cookies, credentials, proxy overrides or DRM workarounds.
    python=sys.executable
    if os.name=='nt' and os.path.basename(python).lower()=='pythonw.exe':
        python=os.path.join(os.path.dirname(python),'python.exe')
    return [python,'-u','-m','yt_dlp','--ignore-config','--no-playlist','--no-cookies','--no-cookies-from-browser','--no-cache-dir','--newline','--no-colors','--socket-timeout','20','--retries','0','--fragment-retries','0','--extractor-retries','0','--progress','--no-simulate','--ffmpeg-location',ffmpeg,'--format','bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]','--merge-output-format','mp4','--output',output,'--progress-template','download:KRAKEN:%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.eta)s','--',url]

def parse_progress(line):
    if not line.startswith('KRAKEN:'):return None
    parts=line.strip()[7:].split('|')
    if len(parts)!=4:return None
    def num(x):
        try: return max(0,int(float(x)))
        except (ValueError,OverflowError):return 0
    loaded,total,estimate,eta=map(num,parts)
    return loaded,total or estimate,eta if parts[3]!='NA' else None


def diagnostic(line):
    """Only expose bounded, redacted diagnostic output, not signed URLs."""
    line = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', line).strip()
    line = re.sub(r'https?://[^\s]+', '[URL omitida]', line)
    line = re.sub(r'(?i)\b(?:token|signature|cookie|authorization|password)\s*[:=]\s*[^\s,;]+', '[dato omitido]', line)
    return line[:400]


def phase(line):
    if line.startswith(('[youtube]', '[generic]', '[info]')):
        return 'yt-dlp: consultando información y formatos del vídeo'
    if line.startswith('[download]'):
        return 'yt-dlp: preparando pista multimedia'
    if line.startswith(('[Merger]', '[Fixup', '[VideoRemuxer]')):
        return 'yt-dlp: combinando audio y vídeo'
    if line.startswith('WARNING:'):
        return 'yt-dlp: ' + diagnostic(line)
    return None


class YoutubeCancelled(Exception):
    pass


def monitor(cmd, cancel_event, on_event, idle_timeout=120, processing_timeout=300):
    """Read subprocess output independently of the watchdog. No network retries here."""
    flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            stdin=subprocess.DEVNULL, text=True, encoding='utf-8',
                            errors='replace', bufsize=1, creationflags=flags)
    messages = queue.Queue()
    def read():
        try:
            for line in proc.stdout:
                messages.put(line.rstrip())
        finally:
            messages.put(None)
    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    last = time.monotonic()
    started = last
    last_notice = last
    limit = idle_timeout
    error = ''
    tail = deque(maxlen=5)
    ended = False
    try:
        while not ended or proc.poll() is None:
            if cancel_event.is_set():
                raise YoutubeCancelled()
            now = time.monotonic()
            if now - last >= limit:
                raise RuntimeError(f'yt-dlp: sin respuesta durante {int(limit)} s. Se ha detenido la tarea. ' + error)
            if now - last_notice >= 10:
                on_event('waiting', int(now - started))
                last_notice = now
            try:
                line = messages.get(timeout=.2)
            except queue.Empty:
                continue
            if line is None:
                ended = True
                continue
            last = time.monotonic()
            last_notice = last
            if line.strip():
                tail.append(diagnostic(line))
            if re.search(r'(?:^|:\s*)error:', line, re.IGNORECASE):
                error = diagnostic(line)
                on_event('status', 'yt-dlp: ' + error)
            elif (info := parse_progress(line)) is not None:
                limit = idle_timeout
                on_event('progress', info)
            elif (status := phase(line)) is not None:
                if 'combinando audio' in status:
                    limit = processing_timeout
                    on_event('merge', status)
                else:
                    on_event('status', status)
        rc = proc.wait()
        if rc:
            raise RuntimeError(f'yt-dlp (código {rc}): ' + (error or ' | '.join(tail)[-1200:] or 'el proceso terminó sin salida de diagnóstico.'))
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        reader.join(timeout=1)
        if not reader.is_alive():
            proc.stdout.close()


def check_cli():
    """Verify installed CLI flags without accessing any video or network."""
    cmd = command('https://www.youtube.com/watch?v=abcdefghijk', 'video.%(ext)s', 'ffmpeg')
    cmd = cmd[:-2] + ['--help']
    flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
    result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            stdin=subprocess.DEVNULL, encoding='utf-8', errors='replace',
                            timeout=30, creationflags=flags)
    if result.returncode:
        lines = [diagnostic(x) for x in result.stdout.splitlines() if x.strip()]
        raise RuntimeError('Comprobación de argumentos yt-dlp: ' + ' | '.join(lines[-5:])[-1200:])
    print('yt-dlp: argumentos reconocidos (prueba local sin red).')


if __name__ == '__main__':
    check_cli()
