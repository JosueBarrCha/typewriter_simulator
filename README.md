# typewriter_simulator
A typewriter simulator

## Tinta — máquina de escribir virtual (v0.3)

Una aplicación web de escritura enfocada, con una interfaz original inspirada en máquinas de escribir mecánicas. No requiere instalaciones, cuentas, servidores externos ni dependencias.

### Ejecutar

Abre `index.html` en un navegador moderno o, para servir la aplicación localmente, ejecuta:

```bash
python -m http.server 8000
```

Entra en `http://localhost:8000`.

### Funciones

- Editor de texto plano, con una lámpara de latón con luz cálida proyectada hacia arriba que sigue el cursor real, línea activa anclada sobre un riel y avance automático del papel, selección, edición, pegado y deshacer nativos.
- Superficie de escritura amplia y menú compacto para documentos, preferencias, exportación e impresión.
- Sonidos de teclas, espacio, borrado y retorno del carro sintetizados mediante Web Audio con alternativa de muestras PCM WAV generadas localmente; control de volumen y botón Probar sonido. El sonido solo se inicia tras una interacción. Si el navegador restringe el audio en una vista previa, abre el HTML en una pestaña normal y pulsa Activar sonido.
- Varios documentos, título editable, contador de palabras y caracteres y guardado local automático.
- Exportación UTF-8 como texto y formato de impresión.
- Modo concentración, iluminación de día/noche, tres colores de papel y tamaño de letra ajustable.
- Interfaz adaptable a móviles.

Los documentos y preferencias se almacenan en `localStorage` del navegador. No se envía el texto a ningún servidor. **No hay sincronización entre dispositivos ni copias de seguridad automáticas:** exporta tus documentos importantes. El almacenamiento de archivos abiertos directamente desde el sistema puede comportarse de forma distinta según el navegador; se recomienda servir por HTTP.

Atajos: Ctrl/Cmd+S para guardar; Ctrl/Cmd+Shift+F para alternar el modo concentración; Escape para salir de este modo.

### Publicación opcional

En GitHub, ve a Settings → Pages, selecciona Deploy from a branch, rama `main` y carpeta `/(root)`. Espera a que se complete la publicación. La aplicación no necesita compilación.

### Estructura

- `index.html`: estructura semántica, editor y diálogos.
- `styles.css`: diseño del escritorio, papel, carruaje y temas.
- `app.js`: documentos, preferencias, audio, avance y exportación.

### Prueba del navegador

Cada salto de línea o salto automático al final del renglón devuelve la lámpara hacia el margen izquierdo y desplaza el papel una línea hacia arriba. Si desactivas «Avance del papel», puedes editar con desplazamiento libre.

La prueba opcional `smoke_test.py` usa Playwright y Chromium para comprobar edición, persistencia, exportación, desplazamiento, documentos, ajustes y vista móvil. No es una dependencia de la aplicación.

```bash
python -m pip install playwright
python -m playwright install chromium
# En otra terminal, desde la raíz del repositorio:
python -m http.server 8765
# Con el servidor abierto:
python smoke_test.py
```

Para comprobar la geometría del foco de luz y la lógica de activación de audio mediante dobles de prueba, sin dependencias adicionales:

```bash
node logic_test.cjs
```

Esta prueba no reproduce audio en altavoces ni sustituye una prueba visual en un navegador real.
