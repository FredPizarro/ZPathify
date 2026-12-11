let current = {};
const { techLabel, techLines, endpointLines } = ZPathifyPrompt;

function buildPrompt() {
  return ZPathifyPrompt.build(current, readOptions());
}


// Logos disponibles en icons/ (nombres exactos de archivo).
const TECH_LOGOS = {
  React: "icons/React.webp",
  Angular: "icons/angular.webp",
  AngularJS: "icons/angular.webp",
  Vue: "icons/vue.webp",
  Astro: "icons/astro.webp",
};

function renderBadges(tech) {
  const box = document.getElementById("techBadges");
  box.replaceChildren();
  const items = tech ? [...(tech.frameworks || []), ...(tech.libraries || [])] : [];
  if (!items.length) {
    const empty = document.createElement("span");
    empty.className = "badge-empty";
    empty.textContent = "Ningún framework conocido";
    box.appendChild(empty);
    return;
  }
  for (const item of items) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.title = techLabel(item);
    const logo = TECH_LOGOS[item.name];
    if (logo) {
      const img = document.createElement("img");
      img.src = logo;
      img.alt = item.name;
      badge.appendChild(img);
    }
    const text = document.createElement("span");
    text.textContent = techLabel(item);
    badge.appendChild(text);
    box.appendChild(badge);
  }
}


function render(data) {
  current = data || {};
  if (current.tech) current.techText = techLines(current.tech).join("\n");
  current.endpointsText = endpointLines(current.endpoints).join("\n");
  const result = document.getElementById("result");
  if (!data || !data.tag) {
    result.classList.add("hidden");
    return;
  }
  result.classList.remove("hidden");
  document.getElementById("tag").textContent = data.tag;
  renderBadges(data.tech);

  const map = {
    "v-xpathAbs": data.xpathAbs,
    "v-css": data.css,
    "v-classes": data.classes,
    "v-text": data.text,
    "v-url": data.url,
    "v-tech": data.techText,
  };
  for (const [id, val] of Object.entries(map)) {
    document.getElementById(id).textContent = val || "-";
  }

  // Endpoints: solo se muestran si el elemento llamó a alguno.
  const epRow = document.getElementById("row-endpoints");
  const epBox = document.getElementById("v-endpoints");
  epBox.value = current.endpointsText || "";
  epRow.classList.toggle("hidden", !current.endpointsText);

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
    files: ["detect.js"],
    world: "MAIN",
  });
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["prompt.js", "content.js"],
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
    const name = (btn.title || key).replace(/^Copiar /, "");
    flash(ok ? `Copiado: ${name}` : "Vacío");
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
