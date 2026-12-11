// Se ejecuta en el mundo MAIN de la página (world: "MAIN") para poder leer
// variables globales (window.React, window.Vue...) y propiedades internas que
// los frameworks guardan en los nodos del DOM. El content script (mundo aislado)
// no ve nada de eso.
//
// Comunicación con content.js: el content script marca el elemento con
// data-zpathify-pick y dispara el evento "zpathify:detect". Este script responde
// de forma síncrona escribiendo un JSON en data-zpathify-tech sobre <html>.
(() => {
  if (window.__zpathifyDetectInstalled) return;
  window.__zpathifyDetectInstalled = true;

  const PICK_ATTR = "data-zpathify-pick";
  const OUT_ATTR = "data-zpathify-tech";

  function str(x) {
    return typeof x === "string" || typeof x === "number" ? String(x) : "";
  }

  function add(list, name, version) {
    if (list.some((i) => i.name === name)) return;
    list.push({ name, version: str(version) });
  }

  function ancestors(el) {
    const out = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) out.push(n);
    return out;
  }

  function keyWithPrefix(node, prefixes) {
    for (const k of Object.keys(node)) {
      if (prefixes.some((p) => k.startsWith(p))) return k;
    }
    return null;
  }

  // Nombres de 1-2 caracteres suelen venir de código minificado en producción.
  const isMinified = (n) => /^[A-Za-z$_][\w$]?$/.test(n);

  // ---------- Componente dueño del elemento ----------

  function reactComponent(el) {
    for (const n of ancestors(el)) {
      const k = keyWithPrefix(n, ["__reactFiber$", "__reactInternalInstance$"]);
      if (!k) continue;
      let fiber = n[k];
      while (fiber) {
        const t = fiber.type;
        if (t && typeof t !== "string") {
          const name =
            t.displayName ||
            t.name ||
            (t.render && (t.render.displayName || t.render.name)) ||
            (t.type && (t.type.displayName || t.type.name));
          if (name && !isMinified(name)) return name;
        }
        fiber = fiber.return;
      }
      // Con nombres minificados no hay nada útil que mostrar.
      return "";
    }
    return null;
  }

  function vueComponent(el) {
    for (const n of ancestors(el)) {
      const inst = n.__vueParentComponent; // Vue 3 (dev / devtools habilitado)
      if (inst) {
        for (let i = inst; i; i = i.parent) {
          const t = i.type || {};
          const name =
            t.name ||
            t.__name ||
            (t.__file && t.__file.split("/").pop().replace(/\.vue$/, ""));
          if (name) return name;
        }
        return "";
      }
      const vm = n.__vue__; // Vue 2
      if (vm) {
        for (let i = vm; i; i = i.$parent) {
          const o = i.$options || {};
          const name = o.name || o._componentTag;
          if (name) return name;
        }
        return "";
      }
    }
    return null;
  }

  function angularComponent(el) {
    const ng = window.ng;
    for (const n of ancestors(el)) {
      if (ng && typeof ng.getComponent === "function") {
        try {
          const c = ng.getComponent(n);
          if (c && c.constructor && c.constructor.name) return c.constructor.name;
        } catch (e) {
          /* ignorar */
        }
      }
      if (Array.from(n.attributes).some((a) => a.name.startsWith("_nghost-"))) {
        return `<${n.localName}>`;
      }
    }
    return null;
  }

  function svelteComponent(el) {
    for (const n of ancestors(el)) {
      const m = n.__svelte_meta;
      if (m && m.loc && m.loc.file) return m.loc.file.split("/").pop();
    }
    return null;
  }

  function customElementOwner(el) {
    for (const n of ancestors(el)) {
      if (n.localName.includes("-") && window.customElements.get(n.localName)) {
        return `<${n.localName}>`;
      }
    }
    return null;
  }

  // ---------- Frontend ----------

  function hasReactRoot() {
    const candidates = [
      document.getElementById("root"),
      document.getElementById("__next"),
      document.getElementById("app"),
      ...Array.from(document.body ? document.body.children : []),
    ].filter(Boolean);
    return candidates.some(
      (n) => n._reactRootContainer || keyWithPrefix(n, ["__reactContainer$"])
    );
  }

  function vueVersion(el) {
    if (window.Vue && window.Vue.version) return window.Vue.version;
    const roots = [
      ...ancestors(el),
      document.querySelector("[data-v-app]"),
      document.getElementById("app"),
      document.getElementById("__nuxt"),
    ].filter(Boolean);
    for (const n of roots) {
      if (n.__vue_app__) return n.__vue_app__.version || "3";
      if (n.__vue__) {
        const C = n.__vue__.$root && n.__vue__.$root.constructor;
        return (C && (C.version || (C.super && C.super.version))) || "2";
      }
    }
    return null;
  }

  function detectFrontend(el) {
    const W = window;
    const frameworks = [];
    const libraries = [];
    let component = "";

    // React y meta-frameworks
    let reactVer = str(W.React && W.React.version);
    const hook = W.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    if (!reactVer && hook && hook.renderers && hook.renderers.size) {
      for (const r of hook.renderers.values()) {
        if (r && r.version) {
          reactVer = r.version;
          break;
        }
      }
    }
    const reactComp = el ? reactComponent(el) : null;
    if (reactVer || reactComp !== null || hasReactRoot() || document.querySelector("[data-reactroot]")) {
      add(frameworks, "React", reactVer);
      if (reactComp) component = `${reactComp} (React)`;
    }
    if (W.__NEXT_DATA__ || W.next || W.__next_f || document.getElementById("__next") ||
        document.querySelector('script[src*="/_next/"]')) {
      add(frameworks, "Next.js", W.next && W.next.version);
    }
    if (document.getElementById("___gatsby")) add(frameworks, "Gatsby");
    if (W.__remixContext) add(frameworks, "Remix");
    if (W.preact) add(frameworks, "Preact");

    // Vue / Nuxt
    const vVer = el ? vueVersion(el) : null;
    const vueComp = el ? vueComponent(el) : null;
    if (vVer || vueComp !== null || document.querySelector("[data-v-app]")) {
      add(frameworks, "Vue", vVer && /^\d/.test(vVer) ? vVer : "");
      if (vueComp && !component) component = `${vueComp} (Vue)`;
    }
    if (W.__NUXT__ || W.$nuxt || W.useNuxtApp || document.getElementById("__nuxt")) {
      add(frameworks, "Nuxt");
    }

    // Angular / AngularJS
    const ngEl = document.querySelector("[ng-version]");
    if (ngEl) {
      add(frameworks, "Angular", ngEl.getAttribute("ng-version"));
      const c = el ? angularComponent(el) : null;
      if (c && !component) component = `${c} (Angular)`;
    }
    if (W.angular && W.angular.version) add(frameworks, "AngularJS", W.angular.version.full);

    // Svelte / SvelteKit
    const svelteVer = W.__svelte && W.__svelte.v && Array.from(W.__svelte.v)[0];
    if (svelteVer || document.querySelector('[class*="svelte-"]')) {
      add(frameworks, "Svelte", svelteVer);
      const c = el ? svelteComponent(el) : null;
      if (c && !component) component = `${c} (Svelte)`;
    }
    if (Object.keys(W).some((k) => k.startsWith("__sveltekit")) ||
        document.querySelector("[data-sveltekit-preload-data]")) {
      add(frameworks, "SvelteKit");
    }

    // Otros frameworks
    if (W._$HY) add(frameworks, "SolidJS");
    const qwik = document.querySelector("[q\\:container]");
    if (qwik) add(frameworks, "Qwik", qwik.getAttribute("q:version"));
    if (document.querySelector("astro-island, astro-slot")) add(frameworks, "Astro");
    if (W.Ember) add(frameworks, "Ember", W.Ember.VERSION);
    if (W.Backbone) add(frameworks, "Backbone", W.Backbone.VERSION);
    if (W.litElementVersions || W.litHtmlVersions) {
      add(frameworks, "Lit", (W.litElementVersions || W.litHtmlVersions)[0]);
    }

    // Librerías
    if (W.jQuery && W.jQuery.fn) add(libraries, "jQuery", W.jQuery.fn.jquery);
    if (W.Alpine) add(libraries, "Alpine.js", W.Alpine.version);
    if (W.htmx) add(libraries, "htmx", W.htmx.version);
    if (W.Livewire) add(libraries, "Livewire");
    if (W.Inertia || document.querySelector("#app[data-page]")) add(libraries, "Inertia.js");
    const bsVer =
      (W.bootstrap && W.bootstrap.Tooltip && W.bootstrap.Tooltip.VERSION) ||
      (W.jQuery && W.jQuery.fn && W.jQuery.fn.tooltip &&
        W.jQuery.fn.tooltip.Constructor && W.jQuery.fn.tooltip.Constructor.VERSION);
    if (bsVer) add(libraries, "Bootstrap", bsVer);
    try {
      const cs = getComputedStyle(document.body || document.documentElement);
      if (cs.getPropertyValue("--tw-border-spacing-x") !== "" ||
          cs.getPropertyValue("--tw-ring-inset") !== "") {
        add(libraries, "Tailwind CSS");
      }
    } catch (e) {
      /* ignorar */
    }

    if (!component && el) {
      const ce = customElementOwner(el);
      if (ce) component = `${ce} (Web Component)`;
    }

    return { frameworks, libraries, component };
  }

  // ---------- Backend (heurístico) ----------

  function detectBackend() {
    const backend = [];
    const push = (label, evidence) => {
      if (!backend.some((b) => b.label === label)) backend.push({ label, evidence });
    };

    const genMeta = document.querySelector('meta[name="generator" i]');
    const generator = genMeta ? genMeta.getAttribute("content") || "" : "";
    const genRules = [
      [/wordpress/i, "PHP (WordPress)"],
      [/drupal/i, "PHP (Drupal)"],
      [/joomla/i, "PHP (Joomla)"],
      [/typo3/i, "PHP (TYPO3)"],
      [/prestashop/i, "PHP (PrestaShop)"],
      [/magento/i, "PHP (Magento)"],
      [/ghost/i, "Node.js (Ghost)"],
      [/hugo/i, "Go (Hugo, sitio estático)"],
      [/jekyll/i, "Ruby (Jekyll, sitio estático)"],
      [/docusaurus/i, "Node.js (Docusaurus, sitio estático)"],
      [/wix/i, "Wix (plataforma)"],
      [/squarespace/i, "Squarespace (plataforma)"],
      [/webflow/i, "Webflow (plataforma)"],
    ];
    for (const [re, label] of genRules) {
      if (re.test(generator)) push(label, `meta generator "${generator}"`);
    }

    if (document.querySelector('link[href*="/wp-content/"], script[src*="/wp-content/"], script[src*="/wp-includes/"]')) {
      push("PHP (WordPress)", "rutas /wp-content/");
    }
    if (window.Shopify || document.querySelector('script[src*="cdn.shopify.com"]')) {
      push("Shopify (Liquid)", "Shopify / cdn.shopify.com");
    }

    const formRules = [
      ['input[name="__VIEWSTATE"]', "C# (ASP.NET Web Forms)", "campo __VIEWSTATE"],
      ['input[name="__RequestVerificationToken"]', "C# (ASP.NET MVC / Core)", "campo __RequestVerificationToken"],
      ['input[name="csrfmiddlewaretoken"]', "Python (Django)", "campo csrfmiddlewaretoken"],
      ['meta[name="csrf-param"][content="authenticity_token"]', "Ruby (Ruby on Rails)", "meta csrf-param authenticity_token"],
      ['input[name="authenticity_token"]', "Ruby (Ruby on Rails)", "campo authenticity_token"],
      ['[wire\\:id], [wire\\:snapshot]', "PHP (Laravel Livewire)", "atributos wire:*"],
      ['input[name="_token"][type="hidden"]', "PHP (Laravel)", "campo _token"],
    ];
    for (const [sel, label, ev] of formRules) {
      try {
        if (document.querySelector(sel)) push(label, ev);
      } catch (e) {
        /* selector no soportado */
      }
    }

    // Solo cookies no HttpOnly son visibles desde JS.
    const cookieNames = document.cookie
      .split(";")
      .map((c) => c.split("=")[0].trim())
      .filter(Boolean);
    const cookieRules = [
      [/^PHPSESSID$/, "PHP"],
      [/^laravel_session$/, "PHP (Laravel)"],
      [/^ci_session$/, "PHP (CodeIgniter)"],
      [/^JSESSIONID$/, "Java (Servlet / Spring)"],
      [/^ASP\.NET_SessionId$/, "C# (ASP.NET)"],
      [/^\.AspNetCore\./, "C# (ASP.NET Core)"],
      [/^csrftoken$/, "Python (Django)"],
      [/^_rails|_session_id$/, "Ruby (Ruby on Rails)"],
      [/^connect\.sid$/, "Node.js (Express)"],
    ];
    for (const name of cookieNames) {
      for (const [re, label] of cookieRules) {
        if (re.test(name)) push(label, `cookie ${name}`);
      }
    }

    const extRules = [
      [/\.php(\b|$)/i, "PHP"],
      [/\.aspx?(\b|$)|\.ashx(\b|$)/i, "C# (ASP.NET)"],
      [/\.jsp(\b|$)|\.do(\b|$)|\.jsf(\b|$)/i, "Java (JSP / Servlet)"],
      [/\.cfm(\b|$)/i, "ColdFusion"],
      [/\.pl(\b|$)|\.cgi(\b|$)/i, "Perl / CGI"],
    ];
    for (const [re, label] of extRules) {
      if (re.test(location.pathname)) push(label, `extensión en la URL`);
    }

    return { backend, generator };
  }

  // ---------- Manejadores de eventos (JS) ----------
  // Los listeners de addEventListener no se pueden leer desde la página; sí los
  // que guardan los frameworks en el nodo y los atributos on*.
  const MAX_FN = 4000;
  const MAX_HANDLERS = 15;

  function fnSource(f) {
    try {
      const s = Function.prototype.toString.call(f);
      return s.length > MAX_FN ? `${s.slice(0, MAX_FN)}\n/* … recortado */` : s;
    } catch (e) {
      return "";
    }
  }

  function collectHandlers(el) {
    const out = [];
    const add = (who, type, source, code) => {
      if (out.length < MAX_HANDLERS && code) out.push({ who, type, source, code });
    };
    ancestors(el)
      .slice(0, 6)
      .forEach((n, depth) => {
        const who = depth === 0 ? "elemento" : `ancestro <${n.localName}> (nivel ${depth})`;
        for (const a of Array.from(n.attributes)) {
          if (/^on[a-z]+$/.test(a.name)) add(who, a.name, "atributo HTML", a.value);
        }
        const pk = keyWithPrefix(n, ["__reactProps$", "__reactEventHandlers$"]);
        if (pk && n[pk]) {
          for (const [k, v] of Object.entries(n[pk])) {
            if (/^on[A-Z]/.test(k) && typeof v === "function") add(who, k, "React", fnSource(v));
          }
        }
        if (n._vei) {
          for (const [k, inv] of Object.entries(n._vei)) {
            const v = inv && inv.value;
            (Array.isArray(v) ? v : [v])
              .filter((f) => typeof f === "function")
              .forEach((f) => add(who, k, "Vue", fnSource(f)));
          }
        }
        const ng = window.ng;
        if (ng && typeof ng.getListeners === "function") {
          try {
            ng.getListeners(n).forEach((l) => add(who, l.name, "Angular", fnSource(l.callback)));
          } catch (e) {
            /* ignorar */
          }
        }
        const $ = window.jQuery;
        if ($ && typeof $._data === "function") {
          const ev = $._data(n, "events");
          if (ev) {
            for (const [t, list] of Object.entries(ev)) {
              list.forEach((h) => add(who, t, "jQuery", fnSource(h.handler)));
            }
          }
        }
      });
    return out;
  }

  function detect(el) {
    const front = detectFrontend(el);
    const back = detectBackend();
    let handlers = [];
    try {
      if (el) handlers = collectHandlers(el);
    } catch (e) {
      /* ignorar */
    }
    return { ...front, ...back, handlers, netLog: netLog.slice() };
  }

  // ---------- Captura de endpoints de API ----------
  // Tras seleccionar un elemento, content.js pide vigilarlo. Cuando el usuario
  // hace clic en él (o envía su formulario), se registran durante unos segundos
  // las peticiones fetch / XHR que hace la página. No se guardan cuerpos ni
  // cabeceras de las peticiones: pueden contener credenciales.
  const WATCH_ATTR = "data-zpathify-watch";
  const NET_ATTR = "data-zpathify-net";
  const RECORD_MS = 4000;
  const WATCH_MS = 30000;

  let watchEl = null;
  let watchUntil = 0;
  let recordUntil = 0;
  let captured = [];
  let flushTimer = null;

  function absUrl(u) {
    try {
      return new URL(String(u), location.href).href;
    } catch (e) {
      return String(u);
    }
  }

  // Registro de todas las peticiones fetch/XHR desde que se inyectó el script
  // (método, URL y estado). Lo usa content.js para "Endpoints de datos".
  const netLog = [];
  const MAX_LOG = 150;

  function logRequest(entry) {
    netLog.push(entry);
    if (netLog.length > MAX_LOG) netLog.shift();
  }

  function record(entry) {
    logRequest(entry);
    if (Date.now() > recordUntil) return null;
    captured.push(entry);
    scheduleFlush();
    return entry;
  }

  function scheduleFlush() {
    if (!captured.length) return;
    clearTimeout(flushTimer);
    const wait = Math.max(300, recordUntil - Date.now() + 500);
    flushTimer = setTimeout(flush, wait);
  }

  function flush() {
    document.documentElement.setAttribute(NET_ATTR, JSON.stringify(captured));
    document.dispatchEvent(new CustomEvent("zpathify:net"));
  }

  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (input, init) {
      const method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
      const url = absUrl(input && input.url ? input.url : input);
      const entry = record({ type: "fetch", method, url, status: null }) || netLog[netLog.length - 1];
      const p = origFetch.apply(this, arguments);
      if (entry) {
        p.then(
          (res) => {
            entry.status = res.status;
            scheduleFlush();
          },
          () => {
            entry.status = "error";
            scheduleFlush();
          }
        );
      }
      return p;
    };
  }

  const XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (XHR) {
    const origOpen = XHR.open;
    const origSend = XHR.send;
    XHR.open = function (method, url) {
      this.__zpathify = { method: String(method || "GET").toUpperCase(), url: absUrl(url) };
      return origOpen.apply(this, arguments);
    };
    XHR.send = function () {
      const info = this.__zpathify;
      if (info) {
        const entry =
          record({ type: "xhr", method: info.method, url: info.url, status: null }) || netLog[netLog.length - 1];
        if (entry) {
          this.addEventListener("loadend", () => {
            entry.status = this.status || "error";
            scheduleFlush();
          });
        }
      }
      return origSend.apply(this, arguments);
    };
  }

  function isWatched(target) {
    return watchEl && Date.now() < watchUntil && target instanceof Node && watchEl.contains(target);
  }

  // Captura en window para adelantarse a los handlers de la página.
  window.addEventListener(
    "click",
    (e) => {
      if (isWatched(e.target)) recordUntil = Date.now() + RECORD_MS;
    },
    true
  );
  window.addEventListener(
    "submit",
    (e) => {
      const form = e.target;
      if (!watchEl || Date.now() > watchUntil) return;
      if (!(form.contains(watchEl) || watchEl.contains(form))) return;
      recordUntil = Date.now() + RECORD_MS;
      const submitter = e.submitter;
      record({
        type: "form",
        method: ((submitter && submitter.getAttribute("formmethod")) || form.method || "GET").toUpperCase(),
        url: absUrl((submitter && submitter.getAttribute("formaction")) || form.getAttribute("action") || location.href),
        status: null,
      });
      flush(); // la página puede navegar enseguida
    },
    true
  );

  document.addEventListener("zpathify:watch", () => {
    const el = document.querySelector(`[${WATCH_ATTR}]`);
    if (!el) return;
    watchEl = el;
    watchUntil = Date.now() + WATCH_MS;
    recordUntil = 0;
    captured = [];
  });

  document.addEventListener("zpathify:detect", () => {
    let result;
    try {
      result = detect(document.querySelector(`[${PICK_ATTR}]`));
    } catch (e) {
      result = { error: String(e) };
    }
    document.documentElement.setAttribute(OUT_ATTR, JSON.stringify(result));
  });
})();
