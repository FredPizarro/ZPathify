// Lógica del prompt compartida entre el popup y el content script.
// Se carga en el popup con <script> y en la página junto a content.js,
// para poder copiar el prompt en el mismo clic de selección.
(() => {
  if (globalThis.ZPathifyPrompt) return;

  // Mismos valores por defecto que las casillas de popup.html.
  const DEFAULT_OPTIONS = {
    tag: true,
    xpathAbs: true,
    xpathRel: false,
    css: true,
    id: true,
    classes: true,
    attrs: false,
    text: true,
    html: false,
    url: true,
    title: false,
    endpoints: true,
  };

  function endpointLines(list) {
    if (!list || !list.length) return [];
    return list.map((e) => {
      const status = e.status === null || e.status === undefined ? "" : ` → ${e.status}`;
      const kind = e.type === "form" ? " (envío de formulario)" : "";
      return `${e.method} ${e.url}${status}${kind}`;
    });
  }

  function techLabel(item) {
    return item.version ? `${item.name} ${item.version}` : item.name;
  }

  // Líneas de contexto técnico. Solo incluye lo que realmente se detectó:
  // si no hay nada, devuelve una lista vacía y la sección no aparece.
  function techLines(tech) {
    if (!tech) return [];
    const lines = [];
    if (tech.frameworks && tech.frameworks.length) {
      lines.push(`Framework: ${tech.frameworks.map(techLabel).join(", ")}`);
    }
    if (tech.component) lines.push(`Componente que renderiza el elemento: ${tech.component}`);
    if (tech.libraries && tech.libraries.length) {
      lines.push(`Librerías: ${tech.libraries.map(techLabel).join(", ")}`);
    }
    if (tech.backend && tech.backend.length) {
      lines.push(
        `Backend (estimado): ${tech.backend
          .map((b) => `${b.label} (según ${b.evidence})`)
          .join(", ")}`
      );
    }
    if (tech.hosting && tech.hosting.length) {
      lines.push(`Servidor / hosting: ${tech.hosting.map((h) => h.label).join(", ")}`);
    }
    return lines;
  }

  function formatAttrs(attrs) {
    if (!attrs) return "";
    return Object.entries(attrs)
      .map(([k, v]) => `${k}="${v}"`)
      .join(" ");
  }

  // Une una lista en español: "a", "a y b", "a, b y c".
  function joinY(items) {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
  }

  function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max)}…` : text;
  }

  // ---------- Plantillas por framework ----------
  // El usuario puede definir un prompt propio para cada framework.
  // Variables: {tag} {url} {title} {css} {cssShort} {xpath} {xpathRel} {id}
  // {classes} {attrs} {text} {html} {endpoints} {framework} {component}.
  // Un bloque [[ ... ]] se elimina si alguna variable que contiene está vacía.

  const TEMPLATE_KEYS = ["React", "Angular", "Vue", "Svelte", "default"];

  // Framework detectado -> plantilla que le corresponde.
  const FRAMEWORK_TO_TEMPLATE = {
    React: "React",
    "Next.js": "React",
    Gatsby: "React",
    Remix: "React",
    Preact: "React",
    Angular: "Angular",
    AngularJS: "Angular",
    Vue: "Vue",
    Nuxt: "Vue",
    Svelte: "Svelte",
    SvelteKit: "Svelte",
  };

  const BASE =
    'Modifica el elemento <{tag}> de {url}, identificado por el siguiente Full Path (CSS): {css} y XPath: {xpath}.[[ Actualmente muestra "{text}".]]';

  // Ejemplos que se cargan con el botón "Cargar ejemplo".
  const TEMPLATE_EXAMPLES = {
    React:
      BASE +
      "[[ Pertenece al componente de React {component}: haz el cambio en su JSX y sus estilos, no en el DOM.]][[ Al hacer clic llama a: {endpoints}.]]",
    Angular:
      BASE +
      "[[ Pertenece al componente de Angular {component}: haz el cambio en su plantilla (.html) y, si hace falta, en su clase (.ts) o estilos (.scss/.css).]][[ Al hacer clic llama a: {endpoints}.]]",
    Vue:
      BASE +
      "[[ Pertenece al componente de Vue {component}: edita su archivo .vue (template, script y style).]][[ Al hacer clic llama a: {endpoints}.]]",
    Svelte:
      BASE +
      "[[ Pertenece al componente de Svelte {component}: edita su archivo .svelte.]][[ Al hacer clic llama a: {endpoints}.]]",
    default: BASE + "[[ Al hacer clic llama a: {endpoints}.]]",
  };

  // Plantilla que corresponde a los frameworks detectados.
  function templateKeyFor(tech) {
    const list = (tech && tech.frameworks) || [];
    for (const fw of list) {
      const key = FRAMEWORK_TO_TEMPLATE[fw.name];
      if (key) return key;
    }
    return "default";
  }

  // Elige la plantilla a usar: la del framework, si no la "default", si no ninguna.
  function pickTemplate(current, templates) {
    if (!templates) return null;
    const key = templateKeyFor(current.tech);
    if (templates[key] && templates[key].trim()) return { key, text: templates[key] };
    if (templates.default && templates.default.trim()) return { key: "default", text: templates.default };
    return null;
  }

  function templateVars(current, on) {
    const val = (opt, v) => (on(opt) && v ? String(v) : "");
    const tech = current.tech || {};
    return {
      tag: val("tag", current.tag),
      url: val("url", current.url),
      title: val("title", current.title),
      css: val("css", current.cssFull || current.css),
      cssShort: val("css", current.css),
      xpath: val("xpathAbs", current.xpathAbs),
      xpathRel: val("xpathRel", current.xpathRel),
      id: val("id", current.id),
      classes: val("classes", current.classes),
      attrs: val("attrs", formatAttrs(current.attrs)),
      text: val("text", current.text && truncate(current.text, 300)),
      html: val("html", current.html),
      endpoints: on("endpoints") ? joinY(endpointLines(current.endpoints)) : "",
      framework: joinY((tech.frameworks || []).map(techLabel)),
      component: (tech.component || "").replace(/ \([^)]*\)$/, ""),
    };
  }

  function renderTemplate(tpl, vars) {
    const fill = (str) =>
      str.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    const withBlocks = tpl.replace(/\[\[([\s\S]*?)\]\]/g, (m, inner) => {
      const keys = Array.from(inner.matchAll(/\{(\w+)\}/g), (x) => x[1]);
      return keys.every((k) => !(k in vars) || vars[k]) ? inner : "";
    });
    return fill(withBlocks).trim();
  }

  function buildPrompt(current, opts, templates) {
    if (!current || !current.tag) return "";
    const options = { ...DEFAULT_OPTIONS, ...(opts || {}) };
    const tpl = pickTemplate(current, templates);
    if (tpl) return renderTemplate(tpl.text, templateVars(current, (k) => !!options[k]));
    return buildDefaultPrompt(current, options);
  }

  function buildDefaultPrompt(current, options) {
    const on = (key) => !!options[key];
    const sentences = [];

    // "Modifica el elemento <small> de URL, identificado por ..."
    let first = on("tag") ? `Modifica el elemento <${current.tag}>` : "Modifica el elemento";
    const hasTitle = on("title") && current.title;
    const hasUrl = on("url") && current.url;
    if (hasTitle && hasUrl) first += ` de la página "${current.title}" (${current.url})`;
    else if (hasUrl) first += ` de ${current.url}`;
    else if (hasTitle) first += ` de la página "${current.title}"`;
    else first += " de esta página";

    const ids = [];
    const cssPath = current.cssFull || current.css;
    if (on("css") && cssPath) ids.push(`Full Path (CSS): ${cssPath}`);
    if (on("xpathAbs") && current.xpathAbs) ids.push(`XPath: ${current.xpathAbs}`);
    if (on("xpathRel") && current.xpathRel) ids.push(`XPath relativo: ${current.xpathRel}`);
    if (on("id") && current.id) ids.push(`ID: ${current.id}`);
    if (on("classes") && current.classes) ids.push(`clases: ${current.classes}`);
    const attrs = formatAttrs(current.attrs);
    if (on("attrs") && attrs) ids.push(`atributos: ${attrs}`);
    if (ids.length) first += `, identificado por el siguiente ${joinY(ids)}`;
    sentences.push(`${first}.`);

    if (on("text") && current.text) {
      sentences.push(`Actualmente muestra "${truncate(current.text, 300)}".`);
    }


    const eps = on("endpoints") ? endpointLines(current.endpoints) : [];
    if (eps.length) sentences.push(`Al hacer clic llama a: ${joinY(eps)}.`);

    let prompt = sentences.join(" ");
    if (on("html") && current.html) prompt += `\n\nHTML actual:\n${current.html}`;
    return prompt;
  }

  globalThis.ZPathifyPrompt = {
    DEFAULT_OPTIONS,
    build: buildPrompt,
    TEMPLATE_KEYS,
    TEMPLATE_EXAMPLES,
    templateKeyFor,
    pickTemplate,
    techLabel,
    techLines,
    endpointLines,
  };
})();
