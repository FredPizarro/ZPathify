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

  function grab(el) {
    return {
      tag: el.nodeName.toLowerCase(),
      xpathAbs: absXPath(el),
      xpathRel: relXPath(el),
      css: buildCss(el),
      classes: classesOf(el),
      id: el.id || "",
      attrs: attrsOf(el),
      text: textOf(el),
      html: outerHtmlOf(el),
      url: location.href,
      title: document.title,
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
    if (el) chrome.storage.local.set({ zpathifyLast: grab(el) });
    stopPicker();
  }

  function onKey(e) {
    if (e.key === "Escape") stopPicker();
  }

  function startPicker() {
    if (active) return;
    active = true;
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
