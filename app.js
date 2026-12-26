// 100 Tage Challenge – App-Logik
// Anmeldung: Firebase Auth (E-Mail + Passwort). Daten: Firestore unter users/<uid>/challenge/state.
// Zusätzlich wird alles lokal im Browser zwischengespeichert, damit die App sofort startet.
// Testmodi (nur für Entwicklung):  ?demo=1  (ohne Firebase)   ?seed=1  (Beispieldaten)   ?today=2027-01-25  (Datum überschreiben)

import { firebaseConfig } from "./firebase-config.js";

const params = new URLSearchParams(location.search);
const DEMO = params.has("demo");
const START = "2027-01-01";           // Tag 1
const TOTAL = 100;
const JOKERS = 3;
const NAMES = { B: "Burpees", W: "Wallballs" };
const FB = "https://www.gstatic.com/firebasejs/11.0.2/";

const $ = (s, r = document) => r.querySelector(s);
const root = document.documentElement;

/* ---------- Zustand ---------- */
let state = { done: {}, jk: {}, ex: "B", updatedAt: 0 };
let user = null;
let fb = null;            // { auth, db, api... } – nur wenn nicht Demo
let saveTimer = null;
let dirty = false;
let syncText = "";

/* ---------- Datum ---------- */
const utc = (y, m, d) => Date.UTC(y, m - 1, d);
function todayParts() {
  const o = params.get("today");
  if (o && /^\d{4}-\d{2}-\d{2}$/.test(o)) {
    const [y, m, d] = o.split("-").map(Number);
    return { y, m, d };
  }
  const n = new Date();
  const real = { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() };
  // Demo vor dem echten Start: so tun, als wäre schon der 12. Januar
  if (DEMO && utc(real.y, real.m, real.d) < utc(2027, 1, 1)) return { y: 2027, m: 1, d: 12 };
  return real;
}
const startParts = START.split("-").map(Number);
function dayNumber() {
  const t = todayParts();
  return Math.round((utc(t.y, t.m, t.d) - utc(...startParts)) / 864e5) + 1;
}
const startOffset = () => (new Date(utc(...startParts)).getUTCDay() + 6) % 7; // Montag = 0

/* ---------- Theme ---------- */
function applyTheme(t) {
  root.className = t === "dark" ? "t-dark" : "t-light";
  document.querySelectorAll("[data-theme-toggle]").forEach((b) => b.setAttribute("aria-checked", String(t === "dark")));
  $('meta[name="theme-color"]').setAttribute("content", t === "dark" ? "#1a181e" : "#dcdbd9");
  try { localStorage.setItem("100tage:theme", t); } catch (e) {}
}
function initTheme() {
  let t = "light";
  try { t = localStorage.getItem("100tage:theme") || "light"; } catch (e) {}
  applyTheme(t);
  document.querySelectorAll("[data-theme-toggle]").forEach((b) =>
    b.addEventListener("click", () => applyTheme(root.classList.contains("t-dark") ? "light" : "dark")));
}

/* ---------- Ansichten ---------- */
function show(id) {
  for (const v of ["loading", "login", "main"]) $("#" + v).hidden = v !== id;
  window.scrollTo(0, 0);
}

/* ---------- Speichern ---------- */
const cacheKey = () => "100tage:state:" + (user ? user.uid : "none");
function loadCache() {
  try {
    const raw = localStorage.getItem(cacheKey());
    if (raw) {
      const s = JSON.parse(raw);
      state = { done: s.done || {}, jk: s.jk || {}, ex: s.ex === "W" ? "W" : "B", updatedAt: s.updatedAt || 0 };
      return true;
    }
  } catch (e) {}
  return false;
}
function saveCache() {
  try { localStorage.setItem(cacheKey(), JSON.stringify(state)); } catch (e) {}
}
function setSync(t) { syncText = t; const el = $("#sync"); if (el) el.textContent = t; }

function changed() {
  state.updatedAt = Date.now();
  saveCache();
  render();
  if (DEMO) return;
  dirty = true;
  setSync("Speichere …");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(pushRemote, 400);
}
async function pushRemote() {
  if (!fb || !user || !dirty) return;
  try {
    const { doc, setDoc } = fb.fs;
    await setDoc(doc(fb.db, "users", user.uid, "challenge", "state"), {
      start: START, done: state.done, jk: state.jk, ex: state.ex, updatedAt: state.updatedAt,
    });
    dirty = false;
    setSync("Gespeichert ✓");
  } catch (e) {
    console.warn("Speichern fehlgeschlagen", e);
    setSync("Offline – wird später gespeichert");
  }
}
async function pullRemote() {
  if (!fb || !user) return;
  try {
    const { doc, getDoc } = fb.fs;
    const snap = await getDoc(doc(fb.db, "users", user.uid, "challenge", "state"));
    if (snap.exists()) {
      const r = snap.data();
      if ((r.updatedAt || 0) > (state.updatedAt || 0)) {
        state = { done: r.done || {}, jk: r.jk || {}, ex: r.ex === "W" ? "W" : "B", updatedAt: r.updatedAt || 0 };
        saveCache();
        render();
      } else if ((r.updatedAt || 0) < (state.updatedAt || 0)) {
        dirty = true; await pushRemote(); return;
      }
    } else if (state.updatedAt) {
      dirty = true; await pushRemote(); return;
    }
    setSync("Gespeichert ✓");
  } catch (e) {
    console.warn("Laden fehlgeschlagen", e);
    setSync("Offline – lokale Daten");
  }
}

/* ---------- Aktionen ---------- */
const todayN = () => dayNumber();
const exToday = () => state.done[todayN()] || state.ex;

function toggleToday() {
  const t = todayN();
  if (t < 1 || t > TOTAL || state.jk[t]) return;
  if (state.done[t]) delete state.done[t]; else state.done[t] = state.ex;
  changed();
}
function setEx(e) {
  const t = todayN();
  state.ex = e;
  if (state.done[t]) state.done[t] = e;
  changed();
}
function cycle(d) {
  if (d < 1 || d > TOTAL || d > todayN()) return;
  if (state.jk[d]) {
    const c = state.jk[d];
    state.jk[d] = c === "open" ? "B" : c === "B" ? "W" : "open";
  } else {
    const c = state.done[d];
    if (!c) state.done[d] = "B"; else if (c === "B") state.done[d] = "W"; else delete state.done[d];
  }
  changed();
}
function jokersLeft() { return Math.max(0, JOKERS - Object.keys(state.jk).length); }
function useJoker() {
  const t = todayN();
  if (t < 1 || t > TOTAL || state.done[t] || state.jk[t] || jokersLeft() === 0) return;
  state.jk[t] = "open";
  changed();
}

/* ---------- Anzeige ---------- */
const svgCheck = '<svg width="%s" height="%s" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const svgDia = '<svg class="dia" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1l10 11-10 11L2 12z"/></svg>';
const nf = (n) => n.toLocaleString("de-DE");

function render() {
  const t = todayN();
  const { done, jk } = state;
  const started = t >= 1;
  const finished = t > TOTAL;
  const ex = exToday();

  /* Kopfzeile */
  const tp = todayParts();
  $("#dateline").textContent = new Date(utc(tp.y, tp.m, tp.d)).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  $("#daypill").textContent = !started ? "Noch " + (1 - t) + (1 - t === 1 ? " Tag" : " Tage") : finished ? "Challenge beendet" : "Tag " + t + " von " + TOTAL;

  /* Übungswahl */
  $("#ex-section").hidden = !started || finished;
  document.querySelectorAll("[data-ex]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ex === ex)));

  /* Zahlen */
  let nB = 0, nW = 0;
  for (let d = 1; d <= TOTAL; d++) {
    const j = jk[d];
    const c = done[d] || (j && j !== "open" ? j : null);
    if (c === "B") nB++; else if (c === "W") nW++;
  }
  let streak = 0;
  if (started) {
    let k = Math.min(t, TOTAL);
    if (!(done[k] || jk[k]) && !finished) k--;
    while (k >= 1 && (done[k] || jk[k])) { streak++; k--; }
  }
  $("#progress-text").textContent = nB + nW + " von " + TOTAL + " Tagen";
  $("#bar-b").style.width = nB + "%";
  $("#bar-w").style.width = nW + "%";
  $("#st-streak").textContent = streak;
  $("#st-nb").textContent = nB; $("#st-nw").textContent = nW;
  $("#st-rb").textContent = nf(nB * 100); $("#st-rw").textContent = nf(nW * 100);

  /* Großer Knopf */
  const todayDone = !!done[t], todayJoker = !!jk[t];
  const stage = $("#stage");
  let html;
  if (!started) {
    html = `<div class="well"><div class="knob is-static is-wait" role="img" aria-label="Start in ${1 - t} Tagen"><span class="big">${1 - t}</span><span class="small">${1 - t === 1 ? "TAG" : "TAGE"}</span></div></div>
            <span class="after">Los geht’s am 1. Januar.</span>`;
  } else if (finished) {
    html = `<div class="well"><div class="knob is-static is-wait" role="img" aria-label="${nB + nW} von 100 Tagen"><span class="big">${nB + nW}</span><span class="small">VON ${TOTAL} TAGEN</span></div></div>
            <span class="after">Die 100 Tage sind vorbei. Danke fürs Durchhalten!</span>`;
  } else if (todayJoker) {
    html = `<div class="well"><div class="knob is-joker" role="img" aria-label="Heute Joker-Tag"><svg width="52" height="52" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l9 10-9 10-9-10z"/></svg><span class="big">Joker</span><span class="small">Heute ausgesetzt</span></div></div>
            <span class="after">Hol den Tag später nach.</span>`;
  } else if (todayDone) {
    html = `<div class="well"><button class="knob is-done" type="button" data-act="toggle" aria-label="Heute erledigt: ${NAMES[ex]}, tippen zum Zurücknehmen">${svgCheck.replace(/%s/g, "60")}<span class="big">Geschafft</span><span class="small">${NAMES[ex]}</span></button></div>
            <span class="after">Stark. Morgen geht es weiter.</span>`;
  } else {
    html = `<div class="well"><button class="knob" type="button" data-act="toggle" aria-label="Heute ist Tag ${t} von ${TOTAL}. Abhaken: 100 ${NAMES[ex]}"><span class="big">${t}</span><span class="small">TAG</span></button></div>
            <button class="cta" type="button" data-act="toggle">${svgCheck.replace(/%s/g, "20")}100 ${NAMES[ex]} erledigt</button>`;
  }
  stage.innerHTML = html;

  /* Joker */
  const left = jokersLeft();
  $("#joker-row").innerHTML = [0, 1, 2].map((i) =>
    `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l9 10-9 10-9-10z" style="fill:${i < left ? "var(--fg2)" : "none"};stroke:${i < left ? "var(--fg2)" : "var(--diamond-off)"}"/></svg>`).join("") +
    `<span>${left} übrig</span>`;
  const jb = $("#joker-btn");
  const jDis = !started || finished || left === 0 || todayDone || todayJoker;
  jb.disabled = jDis;
  jb.textContent = left === 0 ? "Keine Joker mehr" : todayJoker ? "Joker aktiv" : "Joker einsetzen";

  /* Raster */
  let g = "";
  for (let b = 0; b < startOffset(); b++) g += '<div class="cell blank" aria-hidden="true"></div>';
  for (let d = 1; d <= TOTAL; d++) {
    const j = jk[d];
    const open = j === "open";
    const c = done[d] || (j && !open ? j : null);
    const future = d > t;
    const isToday = d === t;
    const lab = "Tag " + d + (open ? ", Joker, noch nachzuholen" : c ? ", " + NAMES[c] + (j ? " nachgeholt" : " erledigt") : future ? ", noch offen" : ", nicht erledigt");
    if (future) { g += `<div class="cell future" aria-label="${lab}">${d}</div>`; continue; }
    let cls = "cell";
    if (open) cls += " joker-open";
    else if (c) cls += c === "B" ? " done-b" : " done-w";
    else if (!isToday) cls += " missed";
    if (isToday) cls += " is-today";
    g += `<button class="${cls}" type="button" data-day="${d}" aria-label="${lab}">${d}${j ? svgDia : ""}</button>`;
  }
  $("#grid").innerHTML = g;
  if (syncText) $("#sync").textContent = syncText;
}

/* ---------- Zurücksetzen ---------- */
function openReset() {
  $("#reset-step1").hidden = false;
  $("#reset-step2").hidden = true;
  $("#reset-word").value = "";
  $("#reset-go").disabled = true;
  $("#reset").hidden = false;
  $("#reset-next").focus();
}
function closeReset() { $("#reset").hidden = true; }
const resetWordOk = () => /^(l(ö|oe)schen)$/i.test($("#reset-word").value.trim());
function doReset() {
  if (!resetWordOk()) return;
  state = { done: {}, jk: {}, ex: "B", updatedAt: Date.now() };
  closeReset();
  changed();
}

/* ---------- Dialog ---------- */
function askJoker() {
  const o = $("#confirm");
  o.hidden = false;
  $("#confirm-yes").focus();
}

/* ---------- Ereignisse ---------- */
function bindMain() {
  $("#main").addEventListener("click", (e) => {
    const a = e.target.closest("[data-act]");
    if (a && a.dataset.act === "toggle") return toggleToday();
    const x = e.target.closest("[data-ex]");
    if (x) { x.blur(); return setEx(x.dataset.ex); }
    const c = e.target.closest("[data-day]");
    if (c) return cycle(Number(c.dataset.day));
  });
  $("#joker-btn").addEventListener("click", askJoker);
  $("#confirm-no").addEventListener("click", () => ($("#confirm").hidden = true));
  $("#confirm-yes").addEventListener("click", () => { $("#confirm").hidden = true; useJoker(); });
  $("#confirm").addEventListener("click", (e) => { if (e.target.id === "confirm") $("#confirm").hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { $("#confirm").hidden = true; closeReset(); } });
  $("#logout").addEventListener("click", logout);
  $("#reset-open").addEventListener("click", openReset);
  $("#reset-cancel1").addEventListener("click", closeReset);
  $("#reset-cancel2").addEventListener("click", closeReset);
  $("#reset-next").addEventListener("click", () => {
    $("#reset-step1").hidden = true; $("#reset-step2").hidden = false; $("#reset-word").focus();
  });
  $("#reset-word").addEventListener("input", () => { $("#reset-go").disabled = !resetWordOk(); });
  $("#reset-word").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doReset(); } });
  $("#reset-go").addEventListener("click", doReset);
  $("#reset").addEventListener("click", (e) => { if (e.target.id === "reset") closeReset(); });
  window.addEventListener("online", () => { if (dirty) pushRemote(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && user) { render(); if (!DEMO) { dirty ? pushRemote() : pullRemote(); } }
  });
}

/* ---------- Anmeldung ---------- */
function authMessage(e) {
  const c = (e && e.code) || "";
  if (c === "auth/invalid-credential" || c === "auth/wrong-password" || c === "auth/user-not-found" || c === "auth/invalid-login-credentials") return "E-Mail oder Passwort stimmt nicht.";
  if (c === "auth/invalid-email") return "Bitte eine gültige E-Mail-Adresse eingeben.";
  if (c === "auth/too-many-requests") return "Zu viele Versuche. Bitte warte kurz und versuche es dann noch einmal.";
  if (c === "auth/network-request-failed") return "Keine Verbindung. Bitte prüfe dein Internet.";
  if (c === "auth/user-disabled") return "Dieses Konto ist gesperrt.";
  return "Das hat nicht geklappt. Bitte versuche es noch einmal.";
}
function bindLogin() {
  const err = $("#login-error");
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const email = $("#email").value.trim(), pw = $("#pw").value;
    if (!email || !pw) { err.textContent = "Bitte E-Mail und Passwort eingeben."; return; }
    const btn = $("#login-btn"); btn.disabled = true; btn.textContent = "Anmelden …";
    try {
      await fb.api.signInWithEmailAndPassword(fb.auth, email, pw);
      $("#pw").value = "";
    } catch (x) {
      err.textContent = authMessage(x);
    } finally { btn.disabled = false; btn.textContent = "Anmelden"; }
  });
  $("#reset-btn").addEventListener("click", async () => {
    const email = $("#email").value.trim();
    if (!email) { err.textContent = "Trag oben deine E-Mail ein, dann schicke ich dir den Link."; return; }
    try {
      await fb.api.sendPasswordResetEmail(fb.auth, email);
      err.textContent = "Falls es ein Konto gibt, ist eine Mail zum Zurücksetzen unterwegs.";
    } catch (x) { err.textContent = authMessage(x); }
  });
}
async function logout() {
  try { if (fb) await fb.api.signOut(fb.auth); } catch (e) {}
  if (DEMO) location.reload();
}

/* ---------- Zusammenfassung oben festhalten ---------- */
function bindSticky() {
  const el = $("#sticky-sum");
  let tick = false;
  const check = () => {
    tick = false;
    el.classList.toggle("is-stuck", el.getBoundingClientRect().top <= 0.5);
  };
  window.addEventListener("scroll", () => { if (!tick) { tick = true; requestAnimationFrame(check); } }, { passive: true });
  window.addEventListener("resize", check);
}

/* ---------- Start ---------- */
function seedDemoStart() {
  const done = {};
  for (let d = 1; d <= 11; d++) done[d] = [4, 5, 9].includes(d) ? "W" : "B";
  state = { done, jk: {}, ex: "B", updatedAt: Date.now() };
  saveCache();
}
function seedDemo() {
  const wall = [4, 5, 11, 12, 13, 19, 20, 22];
  const done = {};
  for (let d = 1; d < 25; d++) if (d !== 9 && d !== 17) done[d] = wall.includes(d) ? "W" : "B";
  state = { done, jk: { 9: "B", 17: "open" }, ex: "B", updatedAt: 1 };
}
function enterApp() {
  show("main");
  $("#who").textContent = user && user.email ? user.email : "";
  render();
}

async function start() {
  initTheme();
  bindMain();
  bindSticky();
  if (DEMO) {
    user = { uid: "demo", email: "" };
    if (params.has("seed")) seedDemo();
    else if (!loadCache() || !state.updatedAt) seedDemoStart();
    $("#demo-banner").hidden = false;
    $("#logout").hidden = true;
    setSync("Demo: nur in diesem Browser gespeichert");
    enterApp();
    return;
  }
  try {
    const [appM, authM, fsM] = await Promise.all([
      import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js"),
    ]);
    const app = appM.initializeApp(firebaseConfig);
    fb = { api: authM, fs: fsM, auth: authM.getAuth(app), db: fsM.getFirestore(app) };
  } catch (e) {
    console.error(e);
    show("login");
    $("#login-error").textContent = "Die Verbindung zu Firebase ist fehlgeschlagen. Bitte lade die Seite neu.";
    return;
  }
  bindLogin();
  fb.api.onAuthStateChanged(fb.auth, (u) => {
    if (u) {
      user = u;
      loadCache();
      setSync("Lade …");
      enterApp();
      pullRemote();
    } else {
      user = null;
      state = { done: {}, jk: {}, ex: "B", updatedAt: 0 };
      show("login");
    }
  });
}
start();
