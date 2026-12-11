<p align="center">
  <img src="icons/icon128.png" alt="ZPathify" width="96" height="96" />
</p>

<h1 align="center">ZPathify</h1>

<p align="center">
  Selecciona cualquier elemento de una página y obtén al instante un prompt listo para pegar en tu asistente de IA, con su selector CSS, XPath, texto y los endpoints que usa.
</p>

---

## Descripción general

ZPathify es una extensión ligera para Google Chrome pensada para desarrolladores. Con un clic sobre un elemento de la página, genera un prompt que lo identifica sin ambigüedad (Full Path CSS, XPath y texto actual) y **lo copia automáticamente al portapapeles**.

Ejemplo de prompt generado:

```
Modifica el elemento <small> de http://localhost:4432/ventas/historial, identificado por el siguiente Full Path (CSS): body > div:nth-of-type(2) > main > div > div:nth-of-type(2) > table > tbody > tr:nth-of-type(1) > td:nth-of-type(3) > div > small y XPath: /html[1]/body[1]/div[2]/main[1]/div[1]/div[2]/table[1]/tbody[1]/tr[1]/td[3]/div[1]/small[1]. Actualmente muestra "44444444".
```

## Características principales

- **Selector visual de elementos:** resalta el elemento bajo el cursor y lo captura con un clic. `Esc` cancela.
- **Copia automática del prompt:** al seleccionar el elemento, el prompt ya está en el portapapeles.
- **Prompt configurable:** elige qué incluir: etiqueta, Full Path (CSS), XPath absoluto o relativo, ID, clases, atributos, texto, HTML externo, URL, título y endpoints.
- **Detección de tecnologías:** muestra con su logo el framework de la página (React, Next.js, Vue, Nuxt, Angular, Svelte, Astro…), las librerías (Tailwind, jQuery, Bootstrap…) y el componente que renderiza el elemento.
- **Lenguaje del backend (estimado):** infiere PHP, Python, Ruby, Java, C#, Node.js y otros a partir de cabeceras, cookies, campos de formulario y meta `generator`.
- **Endpoints de API:** tras seleccionar el elemento, haz clic en él (en los 30 s siguientes) y ZPathify registra las llamadas `fetch`/XHR que dispara, con método, URL y código de respuesta.
- **Código del elemento:** HTML (`outerHTML`), las reglas CSS que le aplican (incluidas `:hover`, `@media`, `@layer`) y sus manejadores de eventos JS (atributos `on*`, React, Vue, jQuery y Angular en modo desarrollo).
- **Hojas de estilo y scripts:** el CSS incluye un comentario con todas las hojas de la página, marcando las de CDN o externas; el JS lista los scripts locales y de CDN.
- **IDs:** id del elemento, de sus ancestros y de sus descendientes.
- **Endpoints de datos:** lista las llamadas `GET`/`POST` que hizo la página y vuelve a pedir las `GET` para marcar cuál devuelve el texto que muestra el elemento.
- **Datos individuales:** cada dato se puede copiar por separado con su botón; al pasar el mouse se indica qué dato es.

## Instalación (modo desarrollador)

1. Descarga o clona esta carpeta.
2. Abre `chrome://extensions`.
3. Activa **Modo de desarrollador** (arriba a la derecha).
4. Pulsa **Cargar descomprimida** y selecciona la carpeta `ZPathify`.
5. Fija la extensión desde el ícono del rompecabezas.

Tras modificar el código, pulsa ↻ en la tarjeta de la extensión y recarga la página que estés probando.

## Uso

1. Abre una página web (http/https).
2. Pulsa el ícono de ZPathify → **Seleccionar elemento**.
3. Haz clic en el elemento deseado. El prompt se copia al portapapeles.
4. *(Opcional)* Haz clic de nuevo en el elemento para capturar los endpoints de API que llama.
5. Abre la extensión para ver los datos, ajustar las opciones del prompt o copiar datos individuales.

## Privacidad

- No envía datos a servidores externos ni incluye analítica o telemetría.
- Lo capturado se guarda solo en `chrome.storage.local` de tu navegador.
- Peticiones de red propias, siempre hacia el sitio que estás inspeccionando o las APIs que ese sitio ya usa:
  - un `HEAD` a la raíz del sitio, para leer las cabeceras `Server` y `X-Powered-By`;
  - hasta 15 `GET` a endpoints que la página ya llamó, para buscar en la respuesta el texto del elemento. Las respuestas no se guardan.
- De los endpoints solo se guardan método, URL y código de estado; nunca cuerpos ni cabeceras de las peticiones.
- La extensión solo actúa en la pestaña activa y cuando tú pulsas **Seleccionar elemento** (permiso `activeTab`).

## Permisos

| Permiso     | Para qué se usa                                             |
|-------------|-------------------------------------------------------------|
| `activeTab` | Acceder a la pestaña actual solo al pulsar la extensión.    |
| `scripting` | Inyectar el selector de elementos y la detección.           |
| `storage`   | Guardar el último elemento capturado y tus opciones.        |

## Estructura

```
ZPathify/
├── manifest.json   Configuración de la extensión (Manifest V3)
├── popup.html      Interfaz del popup
├── popup.css       Estilos del popup
├── popup.js        Lógica del popup
├── prompt.js       Generación del prompt (compartida popup / página)
├── content.js      Selector de elementos, copia automática y cabeceras
├── detect.js       Detección de frameworks y captura de endpoints (mundo MAIN)
└── icons/          Ícono de la extensión y logos de frameworks
```

## Limitaciones

- No funciona en páginas internas de Chrome (`chrome://`) ni en la Chrome Web Store.
- El lenguaje del backend es una estimación; si el servidor oculta sus cabeceras, puede no detectarse.
- En producción, los nombres de componentes suelen estar minificados y no se muestran.
- Los elementos dentro de iframes o Shadow DOM no se capturan correctamente.
