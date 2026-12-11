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

  function buildPrompt(current, opts) {
    if (!current || !current.tag) return "";
    const options = { ...DEFAULT_OPTIONS, ...(opts || {}) };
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
    techLabel,
    techLines,
    endpointLines,
  };
})();
