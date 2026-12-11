(() => {
  if (window.__zpathifyInstalled) return;
  window.__zpathifyInstalled = true;

  let overlay = null;
  let label = null;
  let active = false;

  function absXPath(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el === document.documentElement) return "/html";
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1) {
      let index = 1;
      let sib = node.previousElementSibling;
      while (sib) {
        if (sib.nodeName === node.nodeName) index++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(`${node.nodeName.toLowerCase()}[${index}]`);
      node = node.parentElement;
    }
    return "/" + parts.join("/");
  }

  function relXPath(el) {
    if (!el || el.nodeType !== 1) return "";
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      let index = 1;
      let sib = node.previousElementSibling;
      while (sib) {
        if (sib.nodeName === node.nodeName) index++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(`${node.nodeName.toLowerCase()}[${index}]`);
      if (node.id) break;
      node = node.parentElement;
    }
    return ".//" + parts.join("/");
  }

  function cssEscape(v) {
    if (window.CSS && CSS.escape) return CSS.escape(v);
    return String(v).replace(/([^\w-])/g, "\\$1");
  }

  function buildCss(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id) {
      const idSel = `#${cssEscape(el.id)}`;
      if (document.querySelectorAll(idSel).length === 1) return idSel;
    }
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      let part = node.nodeName.toLowerCase();
      if (node.id) {
        part = `#${cssEscape(node.id)}`;
        parts.unshift(part);
        break;
      }
      const parent = node.parentElement;
      if (parent) {
        const sibs = Array.from(parent.children).filter(
          (c) => c.nodeName === node.nodeName
        );
        if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(" > ");
  }

  // Ruta CSS completa desde <body>, sin atajos por id.
  function buildCssFull(el) {
    if (!el || el.nodeType !== 1) return "";
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      let part = node.nodeName.toLowerCase();
      const parent = node.parentElement;
      if (parent && node !== document.body) {
        const sibs = Array.from(parent.children).filter(
          (c) => c.nodeName === node.nodeName
        );
        if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(" > ");
  }

  function classesOf(el) {
    return el && el.classList ? Array.from(el.classList).join(" ") : "";
  }

  function textOf(el) {
    if (!el) return "";
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function attrsOf(el) {
    const out = {};
    if (!el || !el.attributes) return out;
    for (const a of el.attributes) out[a.name] = a.value;
    return out;
  }

  const MAX_HTML = 50000;
  const MAX_CSS = 30000;

  function outerHtmlOf(el) {
    if (!el) return "";
    const html = el.outerHTML;
    return html.length > MAX_HTML ? `${html.slice(0, MAX_HTML)}\n<!-- … recortado -->` : html;
  }

  // ---------- CSS que aplica al elemento ----------
  // Pseudo-clases de estado y pseudo-elementos: se quitan para probar si la
  // regla aplicaría al elemento en ese estado (:hover, ::before, etc.).
  const STATE_RE =
    /::?(hover|focus|focus-within|focus-visible|active|visited|before|after|placeholder|selection|first-line|first-letter|marker)(?![\w-])/g;
  const GLOBAL_SELECTORS = new Set(["*", "*::before", "*::after", "::before", "::after", ":root", "html", "body", ":host", "::backdrop"]);

  function splitSelectors(text) {
    const parts = [];
    let depth = 0;
    let cur = "";
    for (const ch of text) {
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  }

  // Devuelve null si no aplica; "" si aplica directo; ":hover" etc. si aplica en un estado.
  function ruleMatch(el, selectorText) {
    const isRoot = el === document.documentElement || el === document.body;
    let state = null;
    for (const sel of splitSelectors(selectorText)) {
      if (!isRoot && GLOBAL_SELECTORS.has(sel)) continue;
      try {
        if (el.matches(sel)) return "";
      } catch (e) {
        /* selector no soportado por matches() */
      }
      const states = sel.match(STATE_RE);
      if (states) {
        const base = sel.replace(STATE_RE, "").trim() || "*";
        if (!isRoot && GLOBAL_SELECTORS.has(base)) continue;
        try {
          if (el.matches(base)) state = states.join("");
        } catch (e) {
          /* ignorar */
        }
      }
    }
    return state;
  }

  function sheetName(sheet) {
    if (sheet.href) return sheet.href.split(/[?#]/)[0];
    if (sheet.ownerNode) return "<style> en la página";
    return "hoja construida (adoptedStyleSheets)";
  }

  function collectCss(el) {
    const groups = new Map();
    const blocked = [];
    let total = 0;
    let truncated = false;

    const push = (src, text) => {
      if (total > MAX_CSS) {
        truncated = true;
        return;
      }
      total += text.length;
      if (!groups.has(src)) groups.set(src, []);
      groups.get(src).push(text);
    };

    const walk = (rules, wrappers, src) => {
      for (const r of Array.from(rules)) {
        if (r.selectorText !== undefined && r.style) {
          const state = ruleMatch(el, r.selectorText);
          if (state === null) continue;
          let text = r.cssText;
          for (let i = wrappers.length - 1; i >= 0; i--) text = `${wrappers[i]} {\n  ${text}\n}`;
          push(src, state ? `/* en estado ${state} */\n${text}` : text);
        } else if (r.styleSheet) {
          // @import: recorrer la hoja importada si es legible.
          try {
            if (!r.media || !r.media.mediaText || window.matchMedia(r.media.mediaText).matches) {
              walk(r.styleSheet.cssRules, wrappers, sheetName(r.styleSheet));
            }
          } catch (e) {
            if (r.styleSheet.href) blocked.push(r.styleSheet.href);
          }
        } else if (r.cssRules) {
          if (r.media && !window.matchMedia(r.media.mediaText).matches) continue;
          if (r.conditionText && r.constructor.name === "CSSSupportsRule" && !CSS.supports(r.conditionText)) continue;
          const head = r.cssText.slice(0, r.cssText.indexOf("{")).trim();
          walk(r.cssRules, [...wrappers, head], src);
        }
      }
    };

    const sheets = [...Array.from(document.styleSheets), ...(document.adoptedStyleSheets || [])];
    for (const sheet of sheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch (e) {
        if (sheet.href) blocked.push(sheet.href);
        continue;
      }
      if (rules) walk(rules, [], sheetName(sheet));
    }

    const out = [];
    for (const [src, list] of groups) out.push(`/* ${src} */\n${list.join("\n\n")}`);
    const inline = el.getAttribute("style");
    if (inline) out.push(`/* atributo style del elemento */\nelement.style {\n  ${inline}\n}`);
    if (truncated) out.push("/* … hay más reglas: recortado */");
    const header = stylesheetSummary(blocked);
    if (header) out.unshift(header);
    return out.join("\n\n");
  }

  function isExternal(url) {
    try {
      return new URL(url, location.href).origin !== location.origin;
    } catch (e) {
      return false;
    }
  }

  // Comentario con todas las hojas de estilo de la página (locales y CDN).
  function stylesheetSummary(blocked) {
    const lines = [];
    const seen = new Set();
    const add = (href, extra) => {
      if (!href || seen.has(href)) return;
      seen.add(href);
      const kind = isExternal(href) ? "[CDN / externo]" : "[local]";
      const note = blocked.includes(href) ? " (no legible: otro dominio sin CORS)" : extra || "";
      lines.push(`   ${kind} ${href}${note}`);
    };
    document
      .querySelectorAll('link[rel~="stylesheet"][href]')
      .forEach((l) => add(l.href, l.disabled ? " (deshabilitada)" : ""));
    for (const sheet of Array.from(document.styleSheets)) {
      if (sheet.href) add(sheet.href);
    }
    blocked.forEach((h) => add(h));
    const inlineCount = document.querySelectorAll("style").length;
    if (inlineCount) lines.push(`   [en la página] ${inlineCount} bloque(s) <style>`);
    if (!lines.length) return "";
    return `/* Hojas de estilo de la página:\n${lines.join("\n")}\n*/`;
  }

  // Comentario con los scripts externos (CDN) y locales de la página.
  function scriptSummary() {
    const lines = [];
    const seen = new Set();
    document.querySelectorAll("script[src]").forEach((s) => {
      if (seen.has(s.src) || lines.length >= 40) return;
      seen.add(s.src);
      lines.push(`   ${isExternal(s.src) ? "[CDN / externo]" : "[local]"} ${s.src}`);
    });
    return lines.length ? `/* Scripts de la página:\n${lines.join("\n")}\n*/` : "";
  }

  // ---------- IDs ----------
  function collectIds(el) {
    const lines = [];
    if (el.id) lines.push(`Elemento: #${el.id}`);
    const up = [];
    for (let n = el.parentElement; n && up.length < 10; n = n.parentElement) {
      if (n.id) up.push(`#${n.id}`);
    }
    if (up.length) lines.push(`Ancestros (del más cercano al más lejano): ${up.join(" < ")}`);
    const down = Array.from(el.querySelectorAll("[id]"))
      .slice(0, 40)
      .map((n) => `#${n.id}`);
    if (down.length) lines.push(`Dentro del elemento: ${down.join(", ")}`);
    return lines.join("\n");
  }

  // ---------- Endpoints de datos ----------
  // Lista las peticiones fetch/XHR de la página y vuelve a pedir las GET para
  // ver cuál devuelve el texto que muestra el elemento.
  const MAX_DATA_REQUESTS = 15;
  const MAX_BODY = 2 * 1024 * 1024;

  // Textos a buscar en las respuestas. Los largos se recortan a su inicio
  // (cortando en un espacio) porque la respuesta puede partirlos o escaparlos.
  function needleOf(text) {
    const t = text.replace(/\s+/g, " ").trim();
    if (t.length < 2) return "";
    if (t.length <= 120) return t;
    const cut = t.slice(0, 60);
    const sp = cut.lastIndexOf(" ");
    return sp > 20 ? cut.slice(0, sp) : cut;
  }

  function textNeedles(el) {
    const needles = new Set();
    const full = needleOf(el.innerText || el.textContent || "");
    if (full) needles.add(full);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode() && needles.size < 8) {
      const n = needleOf(walker.currentNode.nodeValue);
      if (n) needles.add(n);
    }
    return Array.from(needles);
  }

  function pageRequests(netLog) {
    const map = new Map();
    for (const e of performance.getEntriesByType("resource")) {
      if (e.initiatorType !== "fetch" && e.initiatorType !== "xmlhttprequest") continue;
      if (!map.has(e.name)) {
        map.set(e.name, { method: "", url: e.name, status: e.responseStatus || null });
      }
    }
    for (const e of netLog || []) {
      const prev = map.get(e.url);
      map.set(e.url, { method: e.method, url: e.url, status: e.status || (prev && prev.status) || null });
    }
    // Quitar la petición HEAD propia de ZPathify (cabeceras del servidor).
    const own = `${location.origin}/`;
    return Array.from(map.values()).filter(
      (r) => r.method !== "HEAD" && !(r.url === own && !r.method)
    );
  }

  async function probe(req, needles) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    try {
      const res = await fetch(req.url, {
        method: "GET",
        credentials: "include",
        cache: "force-cache",
        signal: ctrl.signal,
      });
      req.status = req.status || res.status;
      if (!req.method && res.ok) req.method = "GET";
      const body = (await res.text()).slice(0, MAX_BODY);
      for (const n of needles) {
        const escaped = JSON.stringify(n).slice(1, -1);
        if (body.includes(n) || body.includes(escaped)) {
          req.match = n;
          break;
        }
      }
    } catch (e) {
      /* CORS, red o tiempo agotado: se deja sin verificar */
    } finally {
      clearTimeout(timer);
    }
  }

  async function findDataEndpoints(el, netLog) {
    const reqs = pageRequests(netLog).filter((r) => /^https?:/.test(r.url));
    if (!reqs.length) return [];
    const needles = textNeedles(el);
    if (needles.length) {
      const gets = reqs.filter((r) => !r.method || r.method === "GET").slice(-MAX_DATA_REQUESTS);
      await Promise.all(gets.map((r) => probe(r, needles)));
    }
    return reqs;
  }

  function formatDataEndpoints(list) {
    if (!list || !list.length) return "";
    const fmt = (r) => {
      const status = r.status ? ` → ${r.status}` : "";
      return `${r.method || "(método no registrado)"} ${r.url}${status}`;
    };
    const hits = list.filter((r) => r.match);
    const rest = list.filter((r) => !r.match);
    const parts = [];
    if (hits.length) {
      parts.push(
        `// Endpoints que devuelven el dato del elemento:\n${hits
          .map((r) => `${fmt(r)}   // contiene "${r.match}"`)
          .join("\n")}`
      );
    }
    if (rest.length) {
      parts.push(`// Otras llamadas de la página:\n${rest.slice(-30).map(fmt).join("\n")}`);
    }
    return parts.join("\n\n");
  }

  async function saveDataEndpoints(el, data, netLog) {
    let list;
    try {
      list = await findDataEndpoints(el, netLog);
    } catch (e) {
      return;
    }
    const text = formatDataEndpoints(list);
    if (!text) return;
    const { zpathifyLast } = await chrome.storage.local.get("zpathifyLast");
    if (!zpathifyLast || zpathifyLast.pickedAt !== data.pickedAt) return;
    zpathifyLast.dataEndpoints = list;
    zpathifyLast.dataEndpointsText = text;
    await chrome.storage.local.set({ zpathifyLast });
  }

  function formatHandlers(list) {
    return (list || [])
      .map((h) => `// ${h.who} · ${h.type} (${h.source})\n${h.code}`)
      .join("\n\n");
  }

  // Pide a detect.js (mundo MAIN) que analice la página y el elemento.
  // dispatchEvent es síncrono: al volver, el resultado ya está en el atributo.
  function detectTech(el) {
    const PICK_ATTR = "data-zpathify-pick";
    const OUT_ATTR = "data-zpathify-tech";
    const root = document.documentElement;
    try {
      el.setAttribute(PICK_ATTR, "");
      root.removeAttribute(OUT_ATTR);
      document.dispatchEvent(new CustomEvent("zpathify:detect"));
      const raw = root.getAttribute(OUT_ATTR);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    } finally {
      el.removeAttribute(PICK_ATTR);
      root.removeAttribute(OUT_ATTR);
    }
  }

  // Cabeceras HTTP de la raíz del sitio (no de la URL actual, para no repetir
  // peticiones con efectos como enlaces de un solo uso).
  async function detectHeaders() {
    if (!/^https?:$/.test(location.protocol)) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const res = await fetch(`${location.origin}/`, {
        method: "HEAD",
        credentials: "omit",
        cache: "no-store",
        signal: ctrl.signal,
      });
      const h = (k) => res.headers.get(k) || "";
      const backend = [];
      const hosting = [];
      const push = (list, label, evidence) => {
        if (!list.some((b) => b.label === label)) list.push({ label, evidence });
      };

      const powered = h("x-powered-by");
      const server = h("server");
      const poweredRules = [
        [/php\/?([\d.]*)/i, (m) => `PHP${m[1] ? " " + m[1] : ""}`],
        [/asp\.net/i, () => "C# (ASP.NET)"],
        [/next\.js/i, () => "Node.js (Next.js)"],
        [/nuxt/i, () => "Node.js (Nuxt)"],
        [/express/i, () => "Node.js (Express)"],
        [/servlet|jsp|jboss|tomcat|undertow/i, () => "Java"],
        [/django/i, () => "Python (Django)"],
        [/phusion|passenger/i, () => "Ruby (Passenger)"],
      ];
      for (const [re, fn] of poweredRules) {
        const m = powered.match(re);
        if (m) push(backend, fn(m), `X-Powered-By: ${powered}`);
      }
      if (h("x-aspnet-version") || h("x-aspnetmvc-version")) {
        push(backend, "C# (ASP.NET)", "cabecera X-AspNet-Version");
      }
      const serverRules = [
        [/gunicorn|uvicorn|werkzeug|hypercorn|python/i, "Python"],
        [/kestrel/i, "C# (ASP.NET Core)"],
        [/microsoft-iis/i, "C# (ASP.NET, IIS)"],
        [/tomcat|jetty|wildfly|glassfish|payara/i, "Java"],
        [/puma|unicorn|webrick|thin/i, "Ruby"],
        [/deno/i, "Deno"],
      ];
      for (const [re, label] of serverRules) {
        if (re.test(server)) push(backend, label, `Server: ${server}`);
      }
      if (h("x-drupal-cache") || h("x-drupal-dynamic-cache")) {
        push(backend, "PHP (Drupal)", "cabecera X-Drupal-Cache");
      }
      if (h("x-shopify-stage") || h("x-shopid")) {
        push(backend, "Shopify (Liquid)", "cabecera X-Shopify");
      }

      if (server) push(hosting, server, "Server");
      if (h("x-vercel-id")) push(hosting, "Vercel", "X-Vercel-Id");
      if (h("x-nf-request-id")) push(hosting, "Netlify", "X-Nf-Request-Id");
      if (h("cf-ray")) push(hosting, "Cloudflare", "CF-Ray");
      if (h("x-amz-cf-id")) push(hosting, "Amazon CloudFront", "X-Amz-Cf-Id");
      if (h("x-github-request-id")) push(hosting, "GitHub Pages", "X-GitHub-Request-Id");
      if (h("x-served-by") && /cache-/.test(h("x-served-by"))) {
        push(hosting, "Fastly", "X-Served-By");
      }

      return { backend, hosting };
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function mergeBackend(a, b) {
    const out = [...(a || [])];
    for (const item of b || []) {
      if (!out.some((x) => x.label === item.label)) out.push(item);
    }
    return out;
  }

  async function saveWithHeaders(data) {
    const headers = await detectHeaders();
    if (!headers) return;
    const { zpathifyLast } = await chrome.storage.local.get("zpathifyLast");
    // Solo actualizar si sigue siendo la misma captura.
    if (!zpathifyLast || zpathifyLast.pickedAt !== data.pickedAt) return;
    const tech = zpathifyLast.tech || {};
    tech.backend = mergeBackend(tech.backend, headers.backend);
    tech.hosting = headers.hosting;
    zpathifyLast.tech = tech;
    await chrome.storage.local.set({ zpathifyLast });
  }

  function grab(el) {
    return {
      tag: el.nodeName.toLowerCase(),
      xpathAbs: absXPath(el),
      xpathRel: relXPath(el),
      css: buildCss(el),
      cssFull: buildCssFull(el),
      classes: classesOf(el),
      id: el.id || "",
      attrs: attrsOf(el),
      text: textOf(el),
      html: outerHtmlOf(el),
      url: location.href,
      title: document.title,
      pickedAt: Date.now(),
    };
  }

  function ensureOverlay() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #0b5cff;background:rgba(11,92,255,0.12);border-radius:2px;transition:all 0.05s;";
    label = document.createElement("div");
    label.style.cssText =
      "position:fixed;z-index:2147483647;pointer-events:none;background:#0b5cff;color:#fff;font:11px/1.4 monospace;padding:2px 6px;border-radius:3px;white-space:nowrap;max-width:90vw;overflow:hidden;text-overflow:ellipsis;";
    document.documentElement.appendChild(overlay);
    document.documentElement.appendChild(label);
  }

  function removeOverlay() {
    if (overlay) overlay.remove();
    if (label) label.remove();
    overlay = null;
    label = null;
  }

  function positionOverlay(el) {
    if (!overlay || !el) return;
    const r = el.getBoundingClientRect();
    overlay.style.top = `${r.top}px`;
    overlay.style.left = `${r.left}px`;
    overlay.style.width = `${r.width}px`;
    overlay.style.height = `${r.height}px`;
    const tag = el.nodeName.toLowerCase();
    const cls = classesOf(el).split(" ").filter(Boolean)[0];
    label.textContent = cls ? `${tag}.${cls}` : tag;
    let top = r.top - 20;
    if (top < 0) top = r.bottom + 4;
    label.style.top = `${top}px`;
    label.style.left = `${Math.max(2, r.left)}px`;
  }

  function onMove(e) {
    if (!active) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === overlay || el === label) return;
    positionOverlay(el);
  }

  function onClick(e) {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    stopPicker();
    if (!el) return;
    const data = grab(el);
    data.tech = detectTech(el);
    data.handlers = (data.tech && data.tech.handlers) || [];
    if (data.tech) delete data.tech.handlers;
    const netLog = (data.tech && data.tech.netLog) || [];
    if (data.tech) delete data.tech.netLog;
    data.jsText = [scriptSummary(), formatHandlers(data.handlers)].filter(Boolean).join("\n\n");
    data.idsText = collectIds(el);
    try {
      data.cssRules = collectCss(el);
    } catch (e) {
      data.cssRules = "";
    }
    const copied = copyPrompt(data);
    chrome.storage.local
      .set({ zpathifyLast: data })
      .then(() => saveWithHeaders(data))
      .then(() => saveDataEndpoints(el, data, netLog));
    watchEndpoints(el, data, copied);
  }

  // ---------- Copia automática del prompt ----------
  // Las opciones se leen al iniciar el selector: el portapapeles exige hacerlo
  // dentro del propio clic, sin esperas asíncronas de por medio.
  let promptOptions = null;

  function loadPromptOptions() {
    chrome.storage.local.get("zpathifyOptions", (res) => {
      promptOptions = res.zpathifyOptions || null;
    });
  }

  function copyText(text) {
    // execCommand es síncrono y funciona en http:// (clipboard API exige https).
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-1000px;left:-1000px;opacity:0;";
    document.documentElement.appendChild(ta);
    const prevFocus = document.activeElement;
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    ta.remove();
    if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
    if (!ok && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(
        () => showToast("ZPathify: prompt copiado al portapapeles.", 4000),
        () => {}
      );
    }
    return ok;
  }

  function copyPrompt(data) {
    if (!globalThis.ZPathifyPrompt) return false;
    const text = globalThis.ZPathifyPrompt.build(data, promptOptions);
    return text ? copyText(text) : false;
  }

  // ---------- Endpoints de API ----------
  // detect.js (mundo MAIN) intercepta fetch/XHR. Aquí solo se le indica qué
  // elemento vigilar y se guardan los resultados que devuelve.
  let watchedPickedAt = null;
  let toast = null;
  let toastTimer = null;

  function showToast(msg, ms) {
    if (!toast) {
      toast = document.createElement("div");
      toast.style.cssText =
        "position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:340px;background:#0b1f44;color:#fff;font:12px/1.45 system-ui,sans-serif;padding:10px 14px;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.25);pointer-events:none;";
      document.documentElement.appendChild(toast);
    }
    toast.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toast) toast.remove();
      toast = null;
    }, ms);
  }

  function watchEndpoints(el, data, copied) {
    const WATCH_ATTR = "data-zpathify-watch";
    watchedPickedAt = data.pickedAt;
    try {
      el.setAttribute(WATCH_ATTR, "");
      document.dispatchEvent(new CustomEvent("zpathify:watch"));
    } finally {
      el.removeAttribute(WATCH_ATTR);
    }
    showToast(
      (copied ? "ZPathify: prompt copiado al portapapeles. " : "ZPathify: elemento guardado. ") +
        "Haz clic en el elemento (en los próximos 30 s) para capturar los endpoints de API que llama.",
      8000
    );
  }

  document.addEventListener("zpathify:net", async () => {
    const NET_ATTR = "data-zpathify-net";
    const raw = document.documentElement.getAttribute(NET_ATTR);
    document.documentElement.removeAttribute(NET_ATTR);
    if (!raw || watchedPickedAt === null) return;
    let endpoints;
    try {
      endpoints = JSON.parse(raw);
    } catch (e) {
      return;
    }
    const { zpathifyLast } = await chrome.storage.local.get("zpathifyLast");
    if (!zpathifyLast || zpathifyLast.pickedAt !== watchedPickedAt) return;
    zpathifyLast.endpoints = endpoints;
    await chrome.storage.local.set({ zpathifyLast });
    const n = endpoints.length;
    showToast(
      n
        ? `ZPathify: ${n} endpoint${n === 1 ? "" : "s"} capturado${n === 1 ? "" : "s"}. Abre la extensión para verlos.`
        : "ZPathify: el clic no hizo llamadas a API.",
      4000
    );
  });

  function onKey(e) {
    if (e.key === "Escape") stopPicker();
  }

  function startPicker() {
    if (active) return;
    active = true;
    loadPromptOptions();
    ensureOverlay();
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
  }

  function stopPicker() {
    active = false;
    removeOverlay();
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
  }

  window.__zpathifyStartPicker = startPicker;
})();
