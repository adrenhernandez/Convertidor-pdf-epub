# Convertidor PDF a EPUB

Página web que convierte libros PDF a EPUB. Todo ocurre en el navegador: no hay servidor, cuentas, claves ni inteligencia artificial, y el PDF no se sube a ninguna parte.

## Cómo funciona

1. **Lee la página:** `pdf.js` entrega cada letra con su posición, tamaño y fuente.
2. **Encuentra los gráficos:** dibuja la página sin letras. Lo que queda es dibujo, foto o tabla, y se captura junto con sus rótulos.
3. **Rearma el texto:** reglas de posición y tamaño deciden qué es párrafo, título, nota al pie, cita o índice.
4. **Crea el libro:** `JSZip` empaqueta todo como EPUB 3.

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html` | La página: inicio, pantalla del libro y pop ups (portada, gráficos, capítulos, vista previa) |
| `conv.js` | El motor de conversión |
| `pdf.min.js`, `pdf.worker.min.js` | pdf.js 3.11.174 (Apache 2.0) |
| `jszip.min.js` | JSZip 3.10.2 (MIT) |

## Publicar en GitHub Pages

1. En el repositorio: **Settings > Pages**.
2. En **Source** elige **Deploy from a branch**, rama `main`, carpeta `/ (root)`, y guarda.
3. La página queda en `https://TU_USUARIO.github.io/NOMBRE_DEL_REPO/`.

Cada commit en `main` actualiza la página.

## Límites

- Las páginas escaneadas sin texto entran como imagen.
- Los gráficos y las tablas son imágenes, no editables.
- No subas al repositorio los PDF ni los EPUB de tus libros.
