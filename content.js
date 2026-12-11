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

  function outerHtmlOf(el) {
    return el ? el.outerHTML : "";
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
    const copied = copyPrompt(data);
    chrome.storage.local.set({ zpathifyLast: data }).then(() => saveWithHeaders(data));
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
