# Kraken Video Catcher 2.1

Extensión de navegador para detectar, organizar y guardar vídeos propios, de libre distribución o que tengas autorización para descargar.

Kraken reúne varios motores multimedia en una misma interfaz. Selecciona automáticamente el motor compatible con el formato detectado.

## Características

- Detección de archivos MP4 y manifiestos HLS (M3U8) y MPEG-DASH (MPD).
- Agrupación de variantes, selección de calidad y filtrado de recursos auxiliares.
- Títulos, duración, miniaturas y vistas previas animadas cuando están disponibles.
- Progreso, velocidad, tiempo restante estimado y cancelación.
- Preparación de archivos en disco antes de elegir el destino definitivo.
- Integración de LibAV.js, mux.js, FFmpeg y yt-dlp.
- Native Host en segundo plano e interfaz con iconos SVG.
- Instalador único para Windows y Linux.

## Instalación

Descarga y descomprime el ZIP de la versión 2.1. Sigue la guía [installs.md](installs.md), que explica cómo cargar la extensión y registrar el Native Host sin conocimientos previos.

## Novedades

Consulta [CAMBIOS_2.1.md](CAMBIOS_2.1.md) para la corrección de almacenamiento temporal.

Consulta [CAMBIOS_2.0.md](CAMBIOS_2.0.md) para conocer los cambios acumulados y las limitaciones conocidas.

## Compatibilidad y uso responsable

Diseñado para navegadores de escritorio basados en Chromium, como Brave, Chrome y Edge. La disponibilidad de cada formato depende del servidor, el navegador y las dependencias instaladas. No se garantiza compatibilidad universal. Utiliza Kraken únicamente con contenido que tengas derecho a descargar; no está diseñado para eludir DRM ni restricciones de acceso.

## Motores y dependencias

- [FFmpeg](https://ffmpeg.org/) y FFprobe: procesamiento y comprobación multimedia.
- [LibAV.js](https://github.com/Yahweasel/libav.js): procesamiento multimedia en WebAssembly.
- [mux.js](https://github.com/videojs/mux.js): conversión de MPEG-TS a MP4 fragmentado.
- [yt-dlp](https://github.com/yt-dlp/yt-dlp): adaptador para vídeos públicos propios o autorizados.
- Python, Node.js y npm: ejecución del host y preparación de dependencias.

Las bibliotecas externas se obtienen durante la instalación y conservan sus licencias respectivas.
