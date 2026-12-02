# Cómo instalar Kraken Video Catcher 2.0

Esta guía está pensada para quienes nunca han instalado una extensión manualmente. No necesitas saber programar.

Kraken consta de una extensión para el navegador y un pequeño programa auxiliar (Native Host) que trabaja en segundo plano cuando hace falta. Se instalan desde el mismo ZIP.

## 1. Antes de empezar

- Usa un ordenador con Windows o Linux y un navegador compatible de escritorio (por ejemplo, Brave, Chrome o Edge).
- Necesitas conexión a Internet para descargar las dependencias que falten y espacio libre para la instalación y los vídeos.
- Descarga el archivo `Kraken-Video-Catcher-v2.0.zip` desde la sección Releases del repositorio cuando esté publicado.
- Descomprime el ZIP completo en una carpeta que puedas conservar. No ejecutes archivos desde dentro del ZIP.

En Windows puedes hacer clic derecho sobre el ZIP y seleccionar **Extraer todo**. En Linux puedes utilizar el gestor de archivos y seleccionar **Extraer aquí**.

Dentro de la carpeta encontrarás:

```text
Kraken-Video-Catcher-v2.0/
├── install.bat
├── install.sh
├── kraken-catcher/
├── kraken-native-host/
├── README.md
├── CAMBIOS_2.0.md
└── installs.md
```

También se incluyen las pruebas del proyecto. No necesitas ejecutarlas para usar Kraken.

## 2. Añadir la extensión al navegador

Este paso se realiza tanto en Windows como en Linux.

1. Abre tu navegador.
2. Escribe en la barra de direcciones la dirección que corresponda:

   | Navegador | Dirección |
   | --- | --- |
   | Brave | `brave://extensions/` |
   | Chrome | `chrome://extensions/` |
   | Edge | `edge://extensions/` |
   | Chromium | `chrome://extensions/` |
   | Vivaldi | `vivaldi://extensions/` |

3. Si tienes una versión anterior de Kraken, quítala antes de cargar la nueva carpeta. Termina primero cualquier descarga en curso.
4. Activa el interruptor **Modo desarrollador**.
5. Pulsa **Cargar descomprimida** o **Cargar extensión descomprimida**.
6. Selecciona la carpeta `kraken-catcher` que está dentro del ZIP extraído, no la carpeta principal ni `kraken-native-host`.
7. Aparecerá la tarjeta de Kraken Video Catcher.
8. Copia el texto que aparece junto a **ID**. Es una cadena de 32 letras. No copies el nombre de la extensión.

Deja el navegador abierto y continúa con el apartado de tu sistema operativo.

## 3. Instalación en Windows

1. Vuelve a la carpeta principal que has descomprimido.
2. Haz doble clic en `install.bat`.
3. Aparecerá una ventana de terminal. El instalador comprueba las herramientas necesarias e intenta instalar las que falten.
4. Si Windows solicita permiso para instalar una dependencia reconocida, revisa la solicitud y acéptala si procede.
5. Cuando aparezca `ID de Kraken en el navegador (32 letras):`, pega el ID copiado y pulsa Enter.
6. Espera a que aparezca **Instalacion completada**.
7. Pulsa una tecla si la ventana te lo pide.

Solo necesitas ejecutar ese instalador. No hay que ejecutar un segundo instalador de LibAV.

### Si Windows no dispone de winget

Si el instalador indica que falta `winget` y no consigue instalar una dependencia, no hace falta desactivar el antivirus ni modificar políticas del sistema. Instala la dependencia indicada desde su distribuidor oficial, abre de nuevo el instalador y repite el paso.

- Python 3.10 o superior (incluye Tcl/Tk): <https://www.python.org/downloads/>. Activa la opción de añadir Python a PATH si aparece.
- FFmpeg y FFprobe: <https://ffmpeg.org/download.html>. Ambos deben estar disponibles en PATH.
- Node.js LTS y npm: <https://nodejs.org/>.

## 4. Instalación en Linux

1. Abre la carpeta principal extraída en tu gestor de archivos.
2. Haz clic derecho en un espacio vacío y elige **Abrir en terminal** si tu escritorio ofrece esa opción. Si no, abre una terminal y accede a la carpeta con `cd`.
3. Ejecuta:

   ```bash
   bash install.sh
   ```

4. Si faltan paquetes del sistema, el instalador puede solicitar la contraseña de administrador mediante `sudo`. Es normal que al escribirla no aparezcan caracteres.
5. Confirma la instalación de los paquetes que te muestre el gestor de paquetes.
6. Pega el ID de la extensión cuando lo solicite y pulsa Enter.
7. Comprueba que aparezca el mensaje de registro y la indicación de recargar Kraken.

Ejecuta `install.sh` con tu usuario habitual, **sin anteponer `sudo`**. El propio instalador usa sudo únicamente cuando necesita instalar paquetes del sistema.

Se contemplan gestores apt, dnf y pacman. Las instalaciones del navegador mediante Snap o Flatpak pueden necesitar configuración adicional que no está incluida en esta versión.

## 5. Terminar la instalación

1. Regresa al gestor de extensiones del navegador.
2. Pulsa el icono de recargar de la tarjeta de Kraken.
3. Si quieres tenerlo siempre a mano, abre el menú de extensiones (icono de pieza de puzle) y fija Kraken a la barra del navegador.
4. Recarga las páginas que ya tuvieras abiertas para que puedan cargar los scripts de la extensión.

No muevas ni borres la carpeta extraída. El Native Host está registrado con la ruta de esa carpeta.

## 6. Usar Kraken por primera vez

1. Abre un vídeo propio o para el que tengas permiso de descarga.
2. Pulsa reproducir y abre Kraken desde su icono.
3. Si se detecta un formato compatible, aparecerá una ficha.
4. Edita el nombre del archivo y selecciona la calidad si están disponibles.
5. Pulsa **Descargar**. Si aparece una confirmación de autorización, léela antes de continuar.
6. El progreso aparece en la extensión. Una vez preparado el vídeo, el sistema te preguntará dónde quieres guardarlo.
7. Elige la carpeta de destino y confirma el guardado.

No hace falta abrir Python, FFmpeg o yt-dlp a mano. Kraken utiliza automáticamente el motor que corresponde.

## 7. Actualizar a una nueva versión

Finaliza primero las descargas pendientes. Descarga y extrae el ZIP nuevo, quita la extensión anterior, carga la nueva carpeta `kraken-catcher`, copia su ID y ejecuta el instalador correspondiente. Recarga Kraken. Si cambias de ubicación o de ID, vuelve a registrar el host con el instalador.

## 8. Solución de problemas

| Problema | Qué hacer |
| --- | --- |
| No aparece Cargar descomprimida | Activa Modo desarrollador. |
| No se carga la extensión | Comprueba que seleccionaste `kraken-catcher`, que contiene `manifest.json`. |
| Native Host no registrado o desconectado | Ejecuta el instalador de nuevo con el ID actual. Comprueba que no moviste la carpeta. |
| No se detecta el vídeo | Recarga la página y comprueba que el contenido se reproduce y es compatible. |
| Falta la miniatura | Algunos reproductores no permiten obtenerla; no impide necesariamente una descarga. |
| La ficha o el progreso desaparecen al cambiar de pestaña | No pulses Descargar otra vez de inmediato. El trabajo puede continuar en segundo plano; vuelve a la pestaña original y abre Kraken. Puede aparecer el diálogo final aunque no se vea la ficha. |
| Descarga lenta | Consulta la velocidad y el tiempo restante. La velocidad depende también del servidor. |
| No hay espacio suficiente | Libera espacio para archivos temporales y para la copia final. |
| Error de formato o acceso | No todos los vídeos son compatibles. No desactives protecciones del navegador. |

## 9. Desinstalación

Cancela o termina las descargas, quita Kraken del gestor de extensiones y elimina su carpeta cuando ya no la uses. En Linux se incluye `kraken-native-host/uninstall.sh` para retirar el registro nativo. En Windows, quitar la extensión no elimina por sí solo el registro del Native Host; si necesitas retirarlo completamente, elimina únicamente las entradas de `com.krakencatcher.host` correspondientes a Kraken de tu usuario, o pide ayuda a alguien con experiencia. No es necesario quitar Python, Node.js o FFmpeg si otros programas los utilizan.

Usa Kraken solamente con contenido propio, de libre distribución o con autorización para descargarlo.
