"use strict";

const $ = (id) => document.getElementById(id);
const editor = $("editor");
const title = $("docTitle");
const root = document.documentElement;
const studio = $("studio");
const storageKey = "tinta-studio-v1";
const defaults = { desk: "night", paper: "cream", fontSize: 19, autoScroll: true, sound: true, volume: 70 };
const newId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const newDocument = () => ({ id: newId(), title: "Sin título", text: "", updated: Date.now() });
const emptyState = () => {
  const doc = newDocument();
  return { docs: [doc], active: doc.id, settings: { ...defaults } };
};

let loadError = false;
function readState() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return emptyState();
    const saved = JSON.parse(raw);
    const docs = Array.isArray(saved.docs)
      ? saved.docs.filter(d => typeof d.id === "string" && typeof d.title === "string" && typeof d.text === "string" && Number.isFinite(d.updated))
      : [];
    if (!docs.length) return emptyState();
    const settings = { ...defaults, ...saved.settings };
    settings.desk = ["day", "night"].includes(settings.desk) ? settings.desk : defaults.desk;
    settings.paper = ["cream", "white", "sepia"].includes(settings.paper) ? settings.paper : defaults.paper;
    settings.fontSize = Math.round(Math.min(26, Math.max(15, Number(settings.fontSize) || defaults.fontSize)));
    settings.volume = Number.isFinite(Number(settings.volume)) ? Math.min(100, Math.max(0, Number(settings.volume))) : defaults.volume;
    settings.autoScroll = settings.autoScroll !== false;
    settings.sound = settings.sound !== false;
    return { docs, active: docs.some(d => d.id === saved.active) ? saved.active : docs[0].id, settings };
  } catch {
    loadError = true;
    return emptyState();
  }
}
let state = readState();
let pendingSave = null;
let toastTimeout = null;
let returnTimer = null;
let lastCaretLine = 0;
let audioContext = null;
let noiseBuffer = null;
let audioMaster = null;
let audioResume = null;
let audioUnlocked = false;
let audioWarned = false;
let audioFallback = false;
const fallbackSamples = new Map();
let pendingLightFrame = 0;
let focused = false;
const activeDoc = () => state.docs.find(d => d.id === state.active);
const formatNumber = new Intl.NumberFormat("es").format;
const wordCount = (text) => text.trim() ? text.trim().split(/\s+/u).length : 0;
const characterCount = (text) => [...text].length;
const titleOf = doc => doc.title.trim() || "Sin título";

function setSaveStatus(message, error = false) {
  $("saveStatus").textContent = message;
  $("saveStatus").classList.toggle("error", error);
}
function saveNow() {
  clearTimeout(pendingSave);
  pendingSave = null;
  if (loadError) { setSaveStatus("Almacenamiento no legible · exporta tu texto", true); return false; }
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    setSaveStatus("Guardado en este dispositivo");
    return true;
  } catch {
    setSaveStatus("No guardado · exporta tu texto", true);
    return false;
  }
}
function scheduleSave() {
  setSaveStatus("Guardando…");
  clearTimeout(pendingSave);
  pendingSave = setTimeout(saveNow, 250);
}
function toast(message) {
  clearTimeout(toastTimeout);
  $("toast").textContent = message;
  $("toast").hidden = false;
  toastTimeout = setTimeout(() => { $("toast").hidden = true; }, 2500);
}
function updateStats() {
  const words = wordCount(editor.value);
  const chars = characterCount(editor.value);
  $("words").textContent = formatNumber(words);
  $("characters").textContent = formatNumber(chars);
  $("wordLabel").textContent = words === 1 ? "palabra" : "palabras";
  $("charLabel").textContent = chars === 1 ? "carácter" : "caracteres";
}
function updateActive() {
  const doc = activeDoc();
  doc.text = editor.value;
  doc.title = title.value;
  doc.updated = Date.now();
  updateStats();
  scheduleSave();
}
function loadDocument(id, focus = false) {
  if (!state.docs.some(d => d.id === id)) return;
  state.active = id;
  const doc = activeDoc();
  title.value = titleOf(doc);
  editor.value = doc.text;
  editor.scrollTop = 0;
  editor.setSelectionRange(editor.value.length, editor.value.length);
  updateStats();
  requestAnimationFrame(() => {
    resizePaper();
    alignCaret();
    lastCaretLine = getCaretLine();
    if (focus) editor.focus({ preventScroll: true });
  });
  saveNow();
}

// Measure the native textarea caret using an offscreen element with identical text flow.
// This keeps the platform's normal editing, selection, undo and IME behavior intact.
const mirror = document.createElement("div");
Object.assign(mirror.style, { position: "fixed", visibility: "hidden", pointerEvents: "none", top: "0", left: "-10000px", whiteSpace: "pre-wrap", overflowWrap: "break-word", boxSizing: "border-box", margin: "0" });
mirror.setAttribute("aria-hidden", "true");
const beforeCaret = document.createTextNode("");
const marker = document.createElement("span");
marker.textContent = "\u200b";
mirror.append(beforeCaret, marker);
document.body.append(mirror);

function measureCaret() {
  if (!editor.clientHeight) return { top: 0, left: 0, lineHeight: 1, pad: 0 };
  const computed = getComputedStyle(editor);
  for (const prop of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingTop", "paddingRight", "paddingLeft", "textIndent", "tabSize", "wordSpacing"]) {
    mirror.style[prop] = computed[prop];
  }
  mirror.style.width = editor.clientWidth + "px";
  const at = editor.selectionDirection === "backward" ? editor.selectionStart : editor.selectionEnd;
  beforeCaret.nodeValue = editor.value.slice(0, at);
  marker.textContent = editor.value.slice(at) || "\u200b";
  return { top: marker.offsetTop, left: marker.offsetLeft, lineHeight: parseFloat(computed.lineHeight) || 32, pad: parseFloat(computed.paddingTop) || 0 };
}
function getCaretLine() {
  const { top, lineHeight, pad } = measureCaret();
  // offsetTop records the top of the marker's glyph box, so floor removes the line's font inset.
  return Math.max(0, Math.floor((top - pad) / lineHeight));
}
// The rail lives 16px above the bottom edge of the paper. Keep the current
// glyph's top a line-height and a small gap above its lamp, regardless of size.
const RAIL_INSET = 16;
const LAMP_GAP = 7;
function writingLineTop(height, lineHeight) {
  return Math.max(10, height - RAIL_INSET - lineHeight - LAMP_GAP);
}
function resizePaper() {
  const height = editor.clientHeight;
  const computed = getComputedStyle(editor);
  const lineHeight = parseFloat(computed.lineHeight) || 32;
  const fontSize = parseFloat(computed.fontSize) || 19;
  const target = writingLineTop(height, lineHeight);
  // Compensate for the glyph inset within a line box. Leave at least one
  // content line inside the textarea instead of growing its border-box.
  const glyphInset = Math.max(0, (lineHeight - fontSize) / 2);
  const top = Math.max(0, Math.floor(target - glyphInset));
  const bottom = Math.max(0, Math.min(height - top - 1, Math.ceil(height - target - lineHeight + glyphInset + 2)));
  editor.style.paddingTop = top + "px";
  editor.style.paddingBottom = bottom + "px";
}
function positionSpotlight(caret = measureCaret()) {
  const paperRect = $("paper").getBoundingClientRect();
  const editorRect = editor.getBoundingClientRect();
  const x = editorRect.left - paperRect.left + caret.left - editor.scrollLeft;
  const y = editorRect.top - paperRect.top + caret.top - editor.scrollTop + caret.lineHeight + LAMP_GAP;
  $("spotlight").style.left = x + "px";
  $("spotlight").style.top = y + "px";
}
function scheduleSpotlight() {
  if (pendingLightFrame) return;
  pendingLightFrame = requestAnimationFrame(() => {
    pendingLightFrame = 0;
    positionSpotlight();
  });
}
function alignCaret() {
  const caret = measureCaret();
  if (state.settings.autoScroll) {
    editor.scrollTop = Math.max(0, caret.top - writingLineTop(editor.clientHeight, caret.lineHeight));
  }
  positionSpotlight(caret);
}
function returnCarriage() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const paper = $("paper");
  clearTimeout(returnTimer);
  paper.classList.add("returning");
  returnTimer = setTimeout(() => paper.classList.remove("returning"), 160);
}

// Audio must be unlocked within a trusted user gesture. The click preview
// makes audio availability explicit and the synthesized WAV fallback needs
// no network, assets, permissions, or third-party servers.
function updateSoundControl() {
  const enabled = state.settings.sound && state.settings.volume > 0;
  const ready = enabled && audioUnlocked;
  const button = $("soundButton");
  button.classList.toggle("needs-activation", enabled && !ready);
  button.setAttribute("aria-pressed", String(ready));
  const message = ready ? "Desactivar sonido" : "Activar sonido";
  button.setAttribute("aria-label", message);
  button.title = message;
  $("soundLabel").textContent = message;
  $("soundIcon").textContent = ready ? "◖))" : "◖×";
}
function initAudio() {
  if (!state.settings.sound || state.settings.volume <= 0 || audioFallback) return Promise.resolve(false);
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) { audioFallback = true; return Promise.resolve(false); }
  try {
    if (!audioContext || audioContext.state === "closed") {
      audioContext = new Audio();
      audioMaster = audioContext.createDynamicsCompressor();
      audioMaster.threshold.value = -14;
      audioMaster.ratio.value = 4;
      audioMaster.connect(audioContext.destination);
      const length = Math.ceil(audioContext.sampleRate * .35);
      noiseBuffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      audioContext.onstatechange = () => {
        if (!audioFallback) {
          audioUnlocked = audioContext.state === "running";
          updateSoundControl();
        }
      };
    }
    if (audioContext.state === "running") {
      audioUnlocked = true;
      updateSoundControl();
      return Promise.resolve(true);
    }
    if (!audioResume) {
      // Start resume synchronously in the event handler. A browser that never
      // resolves resume must not leave every subsequent keystroke waiting.
      audioResume = Promise.race([
        audioContext.resume().then(() => audioContext.state === "running").catch(() => false),
        new Promise(resolve => setTimeout(() => resolve(false), 650))
      ]).then(ready => {
        audioResume = null;
        audioUnlocked = ready;
        if (!ready) audioFallback = true;
        updateSoundControl();
        return ready;
      });
    }
    return audioResume;
  } catch {
    audioFallback = true;
    return Promise.resolve(false);
  }
}
function noiseHit(time, duration, frequency, amount) {
  const source = audioContext.createBufferSource();
  const filter = audioContext.createBiquadFilter();
  const gain = audioContext.createGain();
  source.buffer = noiseBuffer;
  filter.type = "bandpass"; filter.frequency.value = frequency; filter.Q.value = .62;
  gain.gain.setValueAtTime(Math.max(.0002, amount), time);
  gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
  source.connect(filter).connect(gain).connect(audioMaster);
  source.start(time); source.stop(time + duration);
}
function tone(time, duration, frequency, amount, type = "sine") {
  const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
  oscillator.type = type; oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(Math.max(.0002, amount), time);
  gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
  oscillator.connect(gain).connect(audioMaster);
  oscillator.start(time); oscillator.stop(time + duration);
}
function playMechanical(kind) {
  if (!state.settings.sound || state.settings.volume <= 0 || audioContext?.state !== "running") return;
  const t = audioContext.currentTime + .005;
  const v = state.settings.volume / 100 * .9;
  const variation = .88 + Math.random() * .24;
  if (kind === "return") {
    noiseHit(t, .15, 850, v * .40);
    for (let i = 0; i < 4; i++) noiseHit(t + i * .032, .036, 2100, v * .48);
    noiseHit(t + .15, .06, 750, v * .54);
    tone(t + .025, .30, 1650, v * .18);
    tone(t + .025, .20, 2340, v * .055);
  } else if (kind === "space" || kind === "delete") {
    noiseHit(t, .07, 1000 * variation, v * .67);
    tone(t, .038, 190 * variation, v * .23, "triangle");
  } else {
    noiseHit(t, .035, 2200 * variation, v * .92);
    noiseHit(t + .014, .062, 900 * variation, v * .65);
    tone(t, .035, 280 * variation, v * .23, "triangle");
  }
}
// A real PCM WAV, synthesized once per sound, is a second playback route if
// Web Audio is unavailable or a sandbox suspends its audio context.
function makeSample(kind) {
  const sampleRate = 22050, length = Math.ceil(sampleRate * (kind === "return" ? .34 : .11));
  const data = new ArrayBuffer(44 + length * 2), view = new DataView(data);
  const write = (offset, str) => { for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i)); };
  write(0, "RIFF"); view.setUint32(4, 36 + length * 2, true); write(8, "WAVE"); write(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, length * 2, true);
  let previous = 0;
  for (let i = 0; i < length; i++) {
    const time = i / sampleRate, noise = Math.random() * 2 - 1;
    const high = noise - previous * .72; previous = noise;
    const hit = (start, decay) => time >= start ? Math.exp(-(time-start) * decay) : 0;
    let value;
    if (kind === "return") {
      value = high * .42 * (hit(0,42)+hit(.06,50)+hit(.12,50)+hit(.18,60))
        + Math.sin(2*Math.PI*1650*time) * .19 * hit(.02,13)
        + Math.sin(2*Math.PI*2340*time) * .07 * hit(.02,20);
    } else {
      const soft = kind === "space" || kind === "delete";
      value = high * (soft ? .40 : .58) * hit(0, soft ? 55 : 82)
        + noise * .33 * hit(.014,65)
        + Math.sin(2*Math.PI*(soft ? 180 : 270)*time) * .25 * hit(0,70);
    }
    view.setInt16(44+i*2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true);
  }
  return URL.createObjectURL(new Blob([data], { type: "audio/wav" }));
}
function playFallback(kind, notify) {
  if (!state.settings.sound || state.settings.volume <= 0) return;
  try {
    if (!fallbackSamples.has(kind)) fallbackSamples.set(kind, makeSample(kind));
    const player = new Audio(fallbackSamples.get(kind));
    player.volume = state.settings.volume / 100;
    player.play().then(() => {
      audioUnlocked = true; audioWarned = false;
      updateSoundControl();
    }).catch(() => {
      audioUnlocked = false;
      updateSoundControl();
      if (notify || !audioWarned) {
        toast("El navegador bloqueó el audio. Pulsa Activar sonido e inténtalo nuevamente.");
        audioWarned = true;
      }
    });
  } catch {
    audioUnlocked = false; updateSoundControl();
    if (notify || !audioWarned) { toast("El audio no está disponible en este navegador."); audioWarned = true; }
  }
}
function playSound(kind = "key", notify = false) {
  if (!state.settings.sound || state.settings.volume <= 0) return;
  if (audioFallback) { playFallback(kind, notify); return; }
  if (audioContext?.state === "running") { playMechanical(kind); return; }
  initAudio().then(ready => {
    if (ready) playMechanical(kind);
    else playFallback(kind, notify);
  });
}
function activateAudio() {
  if (state.settings.volume === 0) setSetting("volume", 70);
  if (!state.settings.sound) setSetting("sound", true);
  playSound("key", true);
}

function applySettings() {
  const p = state.settings;
  root.dataset.desk = p.desk;
  root.dataset.paper = p.paper;
  root.style.setProperty("--font-size", p.fontSize + "px");
  $("deskTheme").value = p.desk;
  document.querySelectorAll('[name="paperColor"]').forEach(r => { r.checked = r.value === p.paper; });
  $("fontSize").value = p.fontSize;
  $("sizeValue").textContent = p.fontSize + " px";
  $("autoScroll").checked = p.autoScroll;
  $("paper").classList.toggle("free-scroll", !p.autoScroll);
  $("soundToggle").checked = p.sound;
  $("volume").value = p.volume;
  $("volumeValue").textContent = p.volume + "%";
  $("volume").disabled = !p.sound;
  $("testSoundButton").disabled = false;
  updateSoundControl();
  resizePaper();
  alignCaret();
  lastCaretLine = getCaretLine();
}
function setSetting(key, value) {
  state.settings[key] = value;
  applySettings();
  saveNow();
}
function toggleFocus() {
  focused = !focused;
  studio.classList.toggle("is-focused", focused);
  $("focusButton").setAttribute("aria-pressed", String(focused));
  $("focusLabel").textContent = focused ? "Salir de concentración" : "Modo concentración";
  requestAnimationFrame(() => {
    resizePaper();
    alignCaret();
    editor.focus({ preventScroll: true });
  });
}
function closeDialog(dialog, focusEditor = false) {
  dialog.close();
  if (focusEditor) editor.focus({ preventScroll: true });
}
function renderDocuments() {
  const list = $("docList");
  list.replaceChildren();
  const sorted = [...state.docs].sort((a, b) => b.updated - a.updated);
  for (const doc of sorted) {
    const row = document.createElement("div");
    row.className = "doc-row" + (doc.id === state.active ? " active" : "");
    const open = document.createElement("button");
    open.className = "doc-open";
    open.type = "button";
    const name = document.createElement("span");
    name.className = "doc-name"; name.textContent = titleOf(doc);
    const meta = document.createElement("span");
    meta.className = "doc-date";
    meta.textContent = formatNumber(wordCount(doc.text)) + " palabras · " + new Date(doc.updated).toLocaleDateString("es", { month: "short", day: "numeric", year: "numeric" });
    open.append(name, meta);
    open.addEventListener("click", () => { loadDocument(doc.id, true); closeDialog($("documentsDialog"), true); });
    const remove = document.createElement("button");
    remove.className = "quiet doc-delete"; remove.type = "button"; remove.textContent = "×";
    remove.setAttribute("aria-label", "Eliminar " + titleOf(doc));
    remove.addEventListener("click", () => {
      if (!window.confirm("¿Eliminar «" + titleOf(doc) + "»? Esta acción no se puede deshacer.")) return;
      state.docs = state.docs.filter(d => d.id !== doc.id);
      if (!state.docs.length) state.docs = [newDocument()];
      if (state.active === doc.id) loadDocument(state.docs[0].id);
      else saveNow();
      renderDocuments();
      toast("Documento eliminado.");
    });
    row.append(open, remove);
    list.append(row);
  }
}
function createDocument() {
  const doc = newDocument();
  state.docs.unshift(doc);
  loadDocument(doc.id, true);
  closeDialog($("documentsDialog"), true);
  toast("Nuevo documento creado.");
}
function exportText() {
  const doc = activeDoc();
  const filename = titleOf(doc).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/\.+$/g, "").trim() || "Sin título";
  const url = URL.createObjectURL(new Blob([doc.text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = filename + ".txt";
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Exportación de texto solicitada.");
}
function printText() {
  const area = $("printArea");
  const heading = document.createElement("h1");
  heading.textContent = titleOf(activeDoc());
  const body = document.createElement("div");
  body.textContent = editor.value;
  area.replaceChildren(heading, body);
  window.print();
}

// Both keyboard and pointer gestures can unlock Web Audio; on mobile the
// pointer-up is important. Playback itself happens on actual text input.
editor.addEventListener("pointerup", () => { if (!audioFallback) void initAudio(); });
editor.addEventListener("keydown", () => { if (!audioFallback) void initAudio(); });
editor.addEventListener("beforeinput", () => { if (!audioFallback) void initAudio(); });
editor.addEventListener("scroll", scheduleSpotlight, { passive: true });
editor.addEventListener("select", scheduleSpotlight);
editor.addEventListener("focus", scheduleSpotlight);
document.addEventListener("selectionchange", () => {
  if (document.activeElement === editor) scheduleSpotlight();
});
editor.addEventListener("input", (event) => {
  updateActive();
  if (event.isComposing) { scheduleSpotlight(); return; }
  const type = event.inputType || "";
  const line = getCaretLine();
  if (type === "insertLineBreak" || type === "insertParagraph" || (type === "insertText" && line > lastCaretLine)) {
    playSound("return"); returnCarriage();
  } else if (type.startsWith("delete")) playSound("delete");
  else if (type === "insertText" && event.data === " ") playSound("space");
  else if (type.startsWith("insert")) playSound("key");
  lastCaretLine = line;
  alignCaret();
});
editor.addEventListener("compositionend", () => { updateActive(); lastCaretLine = getCaretLine(); alignCaret(); playSound("key"); });
editor.addEventListener("keyup", event => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
    lastCaretLine = getCaretLine(); alignCaret();
  }
});
editor.addEventListener("click", () => {
  lastCaretLine = getCaretLine();
  if (editor.selectionStart === editor.selectionEnd) alignCaret();
  else positionSpotlight();
});
title.addEventListener("input", updateActive);
title.addEventListener("blur", () => { if (!title.value.trim()) { title.value = "Sin título"; updateActive(); } });
title.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); editor.focus(); } });
$("menuButton").addEventListener("click", () => $("menuDialog").showModal());
$("documentsButton").addEventListener("click", () => { closeDialog($("menuDialog")); saveNow(); renderDocuments(); $("documentsDialog").showModal(); });
$("settingsButton").addEventListener("click", () => { closeDialog($("menuDialog")); $("settingsDialog").showModal(); });
$("newButton").addEventListener("click", createDocument);
$("soundButton").addEventListener("click", () => {
  if (state.settings.sound && audioUnlocked && state.settings.volume > 0) setSetting("sound", false);
  else activateAudio();
});
$("testSoundButton").addEventListener("click", activateAudio);
$("focusButton").addEventListener("click", () => { closeDialog($("menuDialog")); toggleFocus(); });
$("exitFocusButton").addEventListener("click", toggleFocus);
$("exportButton").addEventListener("click", () => { closeDialog($("menuDialog")); exportText(); });
$("printButton").addEventListener("click", () => { closeDialog($("menuDialog")); printText(); });
$("deskTheme").addEventListener("change", event => setSetting("desk", event.target.value));
document.querySelectorAll('[name="paperColor"]').forEach(input => input.addEventListener("change", event => setSetting("paper", event.target.value)));
$("fontSize").addEventListener("input", event => setSetting("fontSize", Number(event.target.value)));
$("autoScroll").addEventListener("change", event => setSetting("autoScroll", event.target.checked));
$("soundToggle").addEventListener("change", event => { setSetting("sound", event.target.checked); if (state.settings.sound) playSound("key"); });
$("volume").addEventListener("input", event => setSetting("volume", Number(event.target.value)));
$("volume").addEventListener("change", () => playSound("key"));
document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => closeDialog(button.closest("dialog"))));
document.querySelectorAll("dialog").forEach(dialog => {
  dialog.addEventListener("click", event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); } });
});
document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault(); const saved = saveNow(); toast(saved ? "Documento guardado." : "No se pudo guardar. Exporta tu texto.");
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "f" && !document.querySelector("dialog[open]")) {
    event.preventDefault(); toggleFocus();
  } else if (event.key === "Escape" && focused && !document.querySelector("dialog[open]")) toggleFocus();
});
const observer = new ResizeObserver(() => { resizePaper(); alignCaret(); lastCaretLine = getCaretLine(); });
observer.observe($("paper"));
window.addEventListener("pagehide", () => { if (pendingSave !== null) saveNow(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && pendingSave !== null) saveNow(); });

applySettings();
loadDocument(state.active, window.matchMedia("(pointer: fine)").matches);
if (loadError) toast("No pudimos leer el almacenamiento anterior. No se sobrescribirá; exporta tus textos.");
