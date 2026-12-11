let current = {};

const OPT_LABELS = {
  tag: "etiqueta",
  xpathAbs: "XPath absoluto",
  xpathRel: "XPath relativo",
  css: "selector CSS",
  id: "ID",
  classes: "clases",
  attrs: "atributos",
  text: "texto",
  html: "HTML externo",
  url: "URL",
  title: "título de la página",
};

function optEnabled(key) {
  const input = document.querySelector(`input[data-opt="${key}"]`);
  return input ? input.checked : false;
}

function formatAttrs(attrs) {
  if (!attrs) return "";
  return Object.entries(attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
}

function buildPrompt() {
  if (!current || !current.tag) return "";
  const parts = [];

  const tag = `el elemento <${current.tag}>`;
  const selected = Object.keys(OPT_LABELS).filter(optEnabled);

  const intro = selected.length
    ? `Modifica ${tag} de esta página. Datos de referencia:`
    : `Modifica ${tag} de esta página.`;

  const lines = [];
  if (optEnabled("tag")) lines.push(`Etiqueta: ${current.tag}`);
  if (optEnabled("xpathAbs") && current.xpathAbs) lines.push(`XPath absoluto: ${current.xpathAbs}`);
  if (optEnabled("xpathRel") && current.xpathRel) lines.push(`XPath relativo: ${current.xpathRel}`);
  if (optEnabled("css") && current.css) lines.push(`Selector CSS: ${current.css}`);
  if (optEnabled("id")) lines.push(`ID: ${current.id || "(sin ID)"}`);
  if (optEnabled("classes")) lines.push(`Clases: ${current.classes || "(sin clases)"}`);
  if (optEnabled("attrs")) lines.push(`Atributos: ${formatAttrs(current.attrs) || "(ninguno)"}`);
  if (optEnabled("text") && current.text) lines.push(`Texto: "${current.text}"`);
  if (optEnabled("html") && current.html) lines.push(`HTML externo:\n${current.html}`);
  if (optEnabled("url") && current.url) lines.push(`URL: ${current.url}`);
  if (optEnabled("title") && current.title) lines.push(`Título: ${current.title}`);

  parts.push(intro);
  if (lines.length) parts.push(lines.join("\n"));
  parts.push(
    "Usa estos datos para localizar el elemento y modificar su contenido, estilo o clases según lo que pida a continuación."
  );

  return parts.join("\n\n");
}

function render(data) {
  current = data || {};
  const result = document.getElementById("result");
  if (!data || !data.tag) {
    result.classList.add("hidden");
    return;
  }
  result.classList.remove("hidden");
  document.getElementById("tag").textContent = data.tag;

  const map = {
    "v-xpathAbs": data.xpathAbs,
    "v-css": data.css,
    "v-classes": data.classes,
    "v-text": data.text,
    "v-url": data.url,
  };
  for (const [id, val] of Object.entries(map)) {
    document.getElementById(id).textContent = val || "-";
  }

  document.getElementById("prompt").value = buildPrompt();
}

function flash(msg) {
  const s = document.getElementById("status");
  s.textContent = msg;
  clearTimeout(flash._t);
  flash._t = setTimeout(() => (s.textContent = ""), 1400);
}

async function copyValue(value) {
  if (!value || value === "-") return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    return true;
  }
}

async function startPicker() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content.js"],
  });
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => window.__zpathifyStartPicker && window.__zpathifyStartPicker(),
  });
  window.close();
}

document.getElementById("pick").addEventListener("click", startPicker);

document.querySelectorAll("input[data-opt]").forEach((cb) => {
  cb.addEventListener("change", () => {
    chrome.storage.local.set({ zpathifyOptions: readOptions() });
    document.getElementById("prompt").value = buildPrompt();
  });
});

function readOptions() {
  const opts = {};
  document.querySelectorAll("input[data-opt]").forEach((cb) => {
    opts[cb.getAttribute("data-opt")] = cb.checked;
  });
  return opts;
}

function applyOptions(opts) {
  if (!opts) return;
  document.querySelectorAll("input[data-opt]").forEach((cb) => {
    const key = cb.getAttribute("data-opt");
    if (key in opts) cb.checked = opts[key];
  });
}

document.querySelectorAll("button[data-copy]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const key = btn.getAttribute("data-copy");
    const ok = await copyValue(current[key]);
    flash(ok ? `Copiado: ${key}` : "Vacío");
  });
});

document.getElementById("copyPrompt").addEventListener("click", async () => {
  const text = document.getElementById("prompt").value;
  const ok = await copyValue(text);
  flash(ok ? "Prompt copiado" : "Nada que copiar");
});

chrome.storage.local.get(["zpathifyLast", "zpathifyOptions"], (res) => {
  applyOptions(res.zpathifyOptions);
  render(res.zpathifyLast);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.zpathifyLast) {
    render(changes.zpathifyLast.newValue);
  }
});
