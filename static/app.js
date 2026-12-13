"use strict";
/* PYQVerse SPA — framework-free, talks to the Flask JSON API.
   Premium rebuild: public landing with real counts + try-a-question,
   dashboard, revision, library, mock, mistakes, bookmarks, stats, pricing. */
const $app = document.getElementById("app");
const $nav = document.getElementById("mainnav");
const $bottom = document.getElementById("bottomnav");
const $userbox = document.getElementById("userbox");

let TOKEN = localStorage.getItem("pyqverse_token") || null;
let USER = null;
let EXAMS = null;
let OVERVIEW = null;

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>',
  flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4 0 7-2.9 7-6.8 0-3-1.8-5-3.2-6.7C14.4 6.7 13 5 13 2c-3 2-4.6 4.3-4.7 7C7.3 8.2 6.5 7 6 5.5 4.9 7.3 4 9.2 4 11.4 4 17 7.6 22 12 22z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.8z"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.5v.5"/></svg>',
};

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function diffName(d) { return { 1: "Easy", 2: "Medium", 3: "Hard" }[d] || "Medium"; }
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2600);
}

async function api(path, opts) {
  opts = opts || {};
  const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  if (TOKEN) headers["Authorization"] = "Bearer " + TOKEN;
  const res = await fetch(path, Object.assign({}, opts, { headers }));
  let data = null;
  try { data = await res.json(); } catch (e) { /* empty body */ }
  if (!res.ok) {
    const err = new Error((data && (data.detail || data.error)) || ("HTTP " + res.status));
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}
async function loadMe() {
  if (!TOKEN) { USER = null; renderChrome(); return; }
  try { USER = (await api("/api/me")).user; }
  catch (e) { TOKEN = null; localStorage.removeItem("pyqverse_token"); USER = null; }
  renderChrome();
}
async function loadExams() {
  if (!EXAMS) EXAMS = (await api("/api/exams")).exams;
  return EXAMS;
}
async function loadOverview() {
  if (!OVERVIEW) OVERVIEW = await api("/api/overview");
  return OVERVIEW;
}

const NAV = [
  ["/", "Home", "home"], ["/revision", "Revision", "refresh"],
  ["/library", "PYQ Library", "book"], ["/mock", "Mock Test", "clock"],
  ["/mistakes", "Mistakes", "alert"], ["/bookmarks", "Bookmarks", "star"],
  ["/stats", "Stats", "chart"], ["/pricing", "Pricing", "target"],
];
function renderChrome() {
  const route = location.hash.replace(/^#/, "") || "/";
  $nav.innerHTML = NAV.map(([p, label]) =>
    `<a href="#${p}" class="${route === p ? "active" : ""}">${label}</a>`).join("");
  const mobile = NAV.filter(([p]) => ["/", "/revision", "/library", "/mock", "/stats"].includes(p));
  $bottom.innerHTML = mobile.map(([p, label, ico]) =>
    `<a href="#${p}" class="${route === p ? "active" : ""}">${ICONS[ico]}<span>${label.replace("PYQ ", "").replace(" Test", "")}</span></a>`).join("");
  if (USER) {
    $userbox.innerHTML =
      `<span class="who">${esc(USER.email)}</span>` +
      `<span class="planbadge ${USER.plan === "pro" ? "pro" : ""}">${esc(USER.plan)}</span>` +
      `<button class="btn secondary small" id="logoutBtn">Log out</button>`;
    document.getElementById("logoutBtn").onclick = () => {
      TOKEN = null; USER = null;
      localStorage.removeItem("pyqverse_token");
      toast("Logged out. See you tomorrow, aspirant.");
      renderChrome(); location.hash = "#/";
      if ((location.hash.replace(/^#/, "") || "/") === "/") route_();
    };
  } else {
    $userbox.innerHTML =
      `<a class="btn secondary small" href="#/login">Log in</a>` +
      `<a class="btn small" href="#/register">Sign up free</a>`;
  }
}

function needLogin(feature, blurb) {
  $app.innerHTML = `<div class="empty" style="margin-top:2rem">
    <div class="e-ico">${ICONS.target}</div>
    <h3>${esc(feature)} needs a free account</h3>
    <p>${esc(blurb || "Your attempts, revision schedule, mistakes and bookmarks are saved to you — so the app remembers what you forget.")}</p>
    <a class="btn" href="#/register">Create free account</a>
    <a class="btn secondary" href="#/login">Log in</a>
    <p class="small muted" style="margin-top:1rem">Just browsing? The <a href="#/library">PYQ library</a> is open to guests.</p>
  </div>`;
}
function emptyState(icon, title, body, ctaHref, ctaLabel) {
  return `<div class="empty"><div class="e-ico">${ICONS[icon] || ICONS.book}</div>
    <h3>${esc(title)}</h3><p>${esc(body)}</p>
    ${ctaHref ? `<a class="btn" href="${ctaHref}">${esc(ctaLabel)}</a>` : ""}</div>`;
}

function tags(q) {
  return `<div class="qmeta"><span class="tag exam">${esc(q.exam)}</span>` +
    `<span class="tag">${esc(q.subject)}</span><span class="tag">${esc(q.topic)}</span>` +
    (q.year ? `<span class="tag">${esc(q.year)}</span>` : "") +
    `<span class="tag diff${q.difficulty}">${diffName(q.difficulty)}</span>` +
    `<span class="tag">${esc(q.type)}</span></div>`;
}
function answerLabel(q) {
  if (q.type === "MCQ" && q.options) return "ABCD"[q.answer] + ". " + q.options[q.answer];
  return String(q.answer);
}

/* Practice card. opts: showBookmark, onAttempt, onBookmark, demo (guest local check) */
function practiceCard(q, opts) {
  opts = opts || {};
  const el = document.createElement("div");
  el.className = "qcard";
  let inner = tags(q) +
    (opts.showBookmark
      ? `<button class="iconbtn ${q.bookmarked ? "on" : ""}" data-act="bm" title="Bookmark" aria-label="Bookmark">${q.bookmarked ? "★" : "☆"}</button>`
      : "") +
    `<div class="qtext">${esc(q.question)}</div>`;
  if (q.type === "MCQ") {
    inner += q.options.map((o, i) =>
      `<button class="opt" data-opt="${i}"><span class="letter">${"ABCD"[i]}</span><span>${esc(o)}</span></button>`).join("");
  } else {
    inner += `<input type="number" step="any" class="nat-input" placeholder="Your numeric answer" aria-label="Numeric answer">`;
  }
  inner += `<div class="qactions">
      <button class="btn small" data-act="check">Check answer</button>
      <button class="btn ghost small" data-act="solution">Show solution</button>
    </div><div class="slot"></div>`;
  el.innerHTML = inner;
  // move bookmark into meta row
  const bm0 = el.querySelector('[data-act="bm"]');
  if (bm0) el.querySelector(".qmeta").appendChild(bm0);

  let chosen = null, answered = false;
  el.querySelectorAll("[data-opt]").forEach(btn => {
    btn.onclick = () => {
      if (answered) return;
      chosen = parseInt(btn.dataset.opt, 10);
      el.querySelectorAll("[data-opt]").forEach(b => b.classList.toggle("sel", b === btn));
    };
  });
  const slot = el.querySelector(".slot");
  function revealSolution() {
    if (!slot.querySelector(".solution")) {
      const d = document.createElement("div");
      d.className = "solution";
      d.innerHTML = `<b class="ans">Answer: ${esc(answerLabel(q))}</b>\n${esc(q.solution || "")}`;
      slot.appendChild(d);
    }
  }
  el.querySelector('[data-act="solution"]').onclick = revealSolution;
  const bmBtn = el.querySelector('[data-act="bm"]');
  if (bmBtn) bmBtn.onclick = async () => {
    try {
      const r = await api("/api/bookmarks", {
        method: "POST", body: JSON.stringify({ question_id: q.id }) });
      q.bookmarked = r.bookmarked;
      bmBtn.textContent = r.bookmarked ? "★" : "☆";
      bmBtn.classList.toggle("on", r.bookmarked);
      toast(r.bookmarked ? "Bookmarked — saved for later." : "Bookmark removed.");
      if (opts.onBookmark) opts.onBookmark();
    } catch (e) { toast(e.message); }
  };
  function markResult(correct, correctAnswer) {
    answered = true;
    el.querySelectorAll("[data-opt]").forEach(b => {
      const i = parseInt(b.dataset.opt, 10);
      if (i === correctAnswer) b.classList.add("correct");
      else if (i === chosen) b.classList.add("wrong");
    });
    revealSolution();
  }
  el.querySelector('[data-act="check"]').onclick = async () => {
    if (answered) return;
    if (q.type === "NAT") {
      const v = el.querySelector(".nat-input").value;
      chosen = v === "" ? null : parseFloat(v);
    }
    if (chosen === null || chosen === undefined || Number.isNaN(chosen)) {
      toast("Pick an answer first."); return;
    }
    if (opts.demo) {  // guest demo: check locally against the real answer
      const correct = q.type === "MCQ" ? chosen === q.answer
        : Math.abs(chosen - q.answer) <= Math.max(0.02, 0.01 * Math.abs(q.answer));
      markResult(correct, q.answer);
      const fb = document.createElement("div");
      fb.className = "feedback " + (correct ? "ok" : "no");
      fb.innerHTML = correct
        ? "Correct! With a free account, this question would return for review in 1 day, then 3, then 7 — that's how it sticks."
        : "Not quite — with a free account this would land in your Mistakes notebook and come back tomorrow until you nail it.";
      slot.appendChild(fb);
      return;
    }
    if (!USER) { location.hash = "#/login"; return; }
    try {
      const r = await api("/api/attempt", {
        method: "POST", body: JSON.stringify({ question_id: q.id, chosen }) });
      markResult(r.correct, r.question.answer);
      const fb = document.createElement("div");
      fb.className = "feedback " + (r.correct ? "ok" : "no");
      fb.textContent = r.correct
        ? `Correct! Next review in ${r.card.interval_days} day(s) — on ${r.card.due_date}.`
        : "Not quite — scheduled again for tomorrow and added to your Mistakes notebook.";
      slot.appendChild(fb);
      if (opts.onAttempt) opts.onAttempt(r);
    } catch (e) { toast(e.message); }
  };
  return el;
}

/* ---------------- Landing (logged out) / Dashboard (logged in) ---------------- */
async function viewHome() {
  if (USER) return viewDashboard();
  $app.innerHTML = `<div class="skel" style="min-height:340px"></div>`;
  const ov = await loadOverview();
  const years = ov.year_min && ov.year_max ? `${ov.year_min}–${ov.year_max}` : "recent years";
  let html = `<section class="hero">
    <div>
      <p class="eyebrow">GATE · JEE Main · NEET — previous-year questions</p>
      <h1>Remember what you study, <span class="hl">PYQ by PYQ.</span></h1>
      <p class="lede">Tell PYQVerse what you studied today. It builds a 5-question
      revision set from real previous-year questions — easy, medium, hard — and
      brings each question back right before you'd forget it.</p>
      <div class="hero-cta">
        <a class="btn big" href="#/register">Start revising — free</a>
        <a class="btn secondary big" href="#/library">Browse the library</a>
      </div>
      <div class="hero-stats">
        <div class="hs"><b>${ov.total_questions}</b><span>curated PYQs, growing</span></div>
        <div class="hs"><b>${ov.with_solutions}</b><span>with full solutions</span></div>
        <div class="hs"><b>${esc(years)}</b><span>paper years covered</span></div>
        <div class="hs"><b>₹0</b><span>to start, no card</span></div>
      </div>
    </div>
    <div class="demo-wrap"><span class="demo-badge">Try a real question</span><div id="demoSlot"></div></div>
  </section>
  <h2>Question bank, exam by exam</h2>
  <p class="muted" style="margin-top:-.4rem">Honest counts from the live bank — a curated, growing set, not a scraped dump.</p>
  <div class="grid cols4">`;
  ov.exams.forEach(e => {
    html += `<a class="card hoverable exam-card" href="#/library" data-exam-link="${e.id}" style="color:var(--ink)">
      <div class="code">${esc(e.code)}</div>
      <div class="count">${e.questions} <small>PYQs</small></div>
      <div class="muted small">${esc(e.name.replace(/\s*\(.*\)/, ""))} · ${e.subjects} subjects · ${e.topics} topics</div>
    </a>`;
  });
  html += `</div>
  <h2>How the revision loop works</h2>
  <div class="steps">
    <div class="card step"><div class="n">1</div><h3>Mark today's topic</h3>
      <p>Finished Network Theorems in class? One tap tells PYQVerse what you studied.</p></div>
    <div class="card step"><div class="n">2</div><h3>Get 5 PYQs, mixed difficulty</h3>
      <p>A fresh set from that topic — 2 easy, 2 medium, 1 hard — each with a full solution.</p></div>
    <div class="card step"><div class="n">3</div><h3>Reviews return on schedule</h3>
      <p>Correct answers push the next review out (1 → 3 → 7 → 16 days). Misses come back tomorrow and sit in your Mistakes notebook until fixed.</p></div>
  </div>
  <h2>Built for the full routine</h2>
  <div class="quick">
    <a class="card hoverable" href="#/mock"><div class="stat-ico">${ICONS.clock}</div>
      <h3>Timed mock tests</h3><p>Exam-hall pressure: palette, timer, instant review with solutions.</p></a>
    <a class="card hoverable" href="#/mistakes"><div class="stat-ico amber">${ICONS.alert}</div>
      <h3>Mistakes notebook</h3><p>Every wrong answer, collected automatically. Fix it once, it leaves the list.</p></a>
    <a class="card hoverable" href="#/stats"><div class="stat-ico">${ICONS.chart}</div>
      <h3>Streaks &amp; subject accuracy</h3><p>See exactly which subject is costing you marks — from your real attempts.</p></a>
  </div>
  <div class="notice" style="margin-top:2rem"><b>Free forever to start.</b>
    The full library, daily revision sets and a daily mock are free.
    Pro (₹199/month) removes the daily caps — checkout opens when payments go live,
    nothing is charged before that. <a href="#/pricing">See pricing →</a></div>`;
  $app.innerHTML = html;
  if (ov.demo_question) {
    document.getElementById("demoSlot").appendChild(
      practiceCard(ov.demo_question, { demo: true }));
  }
  document.querySelectorAll("[data-exam-link]").forEach(a => a.onclick = () => {
    LIB = { exam: parseInt(a.dataset.examLink, 10), subject: null, topic: null };
  });
}

async function viewDashboard() {
  $app.innerHTML = `<div class="skel"></div><div class="skel" style="margin-top:1rem"></div>`;
  const [stats, today, exams] = await Promise.all([
    api("/api/stats"), api("/api/study/today"), loadExams()]);
  const studied = today.topics;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  let html = `<p class="eyebrow">${new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</p>
    <h1>${greet}, aspirant.</h1>
    <div class="grid cols4">
      <div class="card"><div class="stat-ico amber">${ICONS.flame}</div>
        <div class="stat-num">${stats.streak}</div><div class="stat-label">day streak — keep it alive</div></div>
      <div class="card"><div class="stat-ico">${ICONS.refresh}</div>
        <div class="stat-num">${stats.due_count}</div><div class="stat-label">revision questions due now</div></div>
      <div class="card"><div class="stat-ico">${ICONS.target}</div>
        <div class="stat-num">${stats.accuracy == null ? "—" : stats.accuracy + "%"}</div>
        <div class="stat-label">accuracy over ${stats.attempts} attempts</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.alert}</div>
        <div class="stat-num">${stats.mistakes}</div><div class="stat-label">mistakes waiting to be fixed</div></div>
    </div>
    <div class="card" style="margin-top:1rem">
      <h3 style="margin-top:0">What did you study today?</h3>
      <p class="muted small" style="margin-top:-.2rem">Mark a topic and today's fresh revision set is built from its PYQs.</p>
      ${studied.length
        ? `<div style="margin-bottom:.6rem">${studied.map(t =>
            `<span class="chip sel">✓ ${esc(t.subject)} · ${esc(t.name)}</span>`).join("")}</div>`
        : ""}
      <div class="toolbar">
        <div><label class="flabel">Exam</label><select id="stExam"></select></div>
        <div><label class="flabel">Subject</label><select id="stSubject"></select></div>
        <div><label class="flabel">Topic</label><select id="stTopic"></select></div>
        <div class="shrink"><button class="btn" id="stBtn">Mark studied</button></div>
      </div><div id="stMsg"></div>
    </div>
    <div class="quick" style="margin-top:1rem">
      <a class="card hoverable" href="#/revision"><div class="stat-ico">${ICONS.refresh}</div>
        <h3>Today's revision</h3><p>${stats.due_count} due + a fresh set from today's topics.</p></a>
      <a class="card hoverable" href="#/mock"><div class="stat-ico">${ICONS.clock}</div>
        <h3>Timed mock</h3><p>${USER.plan === "free" ? "1 free mock today, up to 15 questions." : "Unlimited mocks on Pro."}</p></a>
      <a class="card hoverable" href="#/library"><div class="stat-ico">${ICONS.book}</div>
        <h3>PYQ library</h3><p>Every question with its solution, filterable by topic and year.</p></a>
    </div>`;
  $app.innerHTML = html;
  const exSel = document.getElementById("stExam");
  const suSel = document.getElementById("stSubject");
  const toSel = document.getElementById("stTopic");
  exSel.innerHTML = exams.map(e => `<option value="${e.id}">${esc(e.name)} (${e.questions})</option>`).join("");
  function fillSubjects() {
    const ex = exams.find(e => e.id == exSel.value);
    suSel.innerHTML = ex.subjects.map(s => `<option value="${s.id}">${esc(s.name)} (${s.questions})</option>`).join("");
    fillTopics();
  }
  function fillTopics() {
    const ex = exams.find(e => e.id == exSel.value);
    const su = ex.subjects.find(s => s.id == suSel.value);
    toSel.innerHTML = su.topics.map(t => `<option value="${t.id}">${esc(t.name)} (${t.questions} PYQs)</option>`).join("");
  }
  exSel.onchange = fillSubjects; suSel.onchange = fillTopics;
  fillSubjects();
  document.getElementById("stBtn").onclick = async () => {
    try {
      await api("/api/study", { method: "POST", body: JSON.stringify({ topic_id: parseInt(toSel.value, 10) }) });
      document.getElementById("stMsg").innerHTML =
        `<div class="feedback ok">Marked. Your revision set now includes this topic — <a href="#/revision">revise now →</a></div>`;
      toast("Topic marked as studied.");
    } catch (e) { toast(e.message); }
  };
}

/* ---------------- Revision ---------------- */
let REV = { queue: [], idx: 0, done: 0, correct: 0 };
async function viewRevision() {
  if (!USER) { needLogin("Revision"); return; }
  $app.innerHTML = `<h1>Today's revision</h1><div class="skel"></div>`;
  let data;
  try { data = await api("/api/revision/today"); }
  catch (e) { $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  REV = { queue: [], idx: 0, done: 0, correct: 0 };
  data.due.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Due review" })));
  data.fresh.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Fresh · from today's topics" })));
  let html = `<p class="eyebrow">Spaced repetition</p><h1>Today's revision</h1>
    <p class="muted">${data.due.length} due review(s) · ${data.fresh.length} fresh question(s).
    Due reviews are always unlimited${USER.plan === "free" ? "; free plan includes 2 fresh sets a day" : ""}.</p>`;
  if (data.fresh_blocked) {
    html += `<div class="notice"><b>Fresh sets used up for today.</b> The free plan includes
      2 fresh sets daily — due reviews still work. <a href="#/pricing">Pro removes the cap →</a></div>`;
  }
  html += `<div class="progressbar" style="margin:1rem 0"><div id="revBar" style="width:0%"></div></div>
    <div id="revSlot"></div><div id="revFoot" style="margin-top:.4rem"></div>`;
  $app.innerHTML = html;
  if (!REV.queue.length) {
    document.getElementById("revSlot").innerHTML = emptyState("refresh",
      "Nothing due right now",
      "Mark a topic as studied on your dashboard and a fresh set of 5 PYQs (easy / medium / hard) will be built from it.",
      "#/", "Go to dashboard");
    return;
  }
  renderRevStep();
}
function renderRevStep() {
  const slot = document.getElementById("revSlot");
  const foot = document.getElementById("revFoot");
  const bar = document.getElementById("revBar");
  if (!slot) return;
  if (REV.idx >= REV.queue.length) {
    bar.style.width = "100%";
    slot.innerHTML = `<div class="card score-hero">
      <div class="stat-ico" style="margin:0 auto .7rem">${ICONS.check}</div>
      <div class="big">${REV.correct}/${REV.done}</div>
      <h3>Session complete</h3>
      <p class="muted">Correct answers push the next review further out
      (1 → 3 → 7 → 16… days); misses return tomorrow. That's the whole game.</p></div>`;
    foot.innerHTML = `<div class="qactions" style="justify-content:center">
      <button class="btn" id="revMore">Get another fresh set</button>
      <a class="btn secondary" href="#/mistakes">Review mistakes</a>
      <a class="btn ghost" href="#/">Dashboard</a></div>`;
    document.getElementById("revMore").onclick = async () => {
      try {
        const r = await api("/api/revision/new", { method: "POST", body: "{}" });
        r.fresh.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Fresh set" })));
        foot.innerHTML = ""; renderRevStep();
      } catch (e) {
        foot.innerHTML = `<div class="notice">${esc(e.message)}
          ${e.data && e.data.upgrade ? ' <a href="#/pricing">See Pro →</a>' : ""}</div>`;
      }
    };
    return;
  }
  const q = REV.queue[REV.idx];
  bar.style.width = Math.round(100 * REV.idx / REV.queue.length) + "%";
  slot.innerHTML = `<p class="muted small" style="font-weight:650">Question ${REV.idx + 1} of ${REV.queue.length} · ${esc(q._kind)}</p>`;
  const card = practiceCard(q, {
    showBookmark: true,
    onAttempt: (r) => {
      REV.done += 1; if (r.correct) REV.correct += 1;
      foot.innerHTML = `<button class="btn" id="revNext">${REV.idx === REV.queue.length - 1 ? "Finish session" : "Next question →"}</button>`;
      document.getElementById("revNext").onclick = () => {
        REV.idx += 1; foot.innerHTML = ""; renderRevStep();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    },
  });
  slot.appendChild(card);
  foot.innerHTML = "";
}

/* ---------------- PYQ Library ---------------- */
let LIB = { exam: null, subject: null, topic: null, reload: null };
async function viewLibrary() {
  const exams = await loadExams();
  if (!LIB.exam) LIB.exam = exams[0].id;
  const total = exams.reduce((a, e) => a + e.questions, 0);
  $app.innerHTML = `<p class="eyebrow">${total} curated PYQs · all with solutions</p>
    <h1>PYQ Library</h1>
    <p class="muted">Browsing is free for guests. ${USER
      ? "Checking an answer saves it to your revision schedule."
      : '<a href="#/register">Create a free account</a> to save attempts, bookmarks and mistakes.'}</p>
    <div id="libExams">${exams.map(e =>
      `<button class="chip ${e.id == LIB.exam ? "sel" : ""}" data-exam="${e.id}">${esc(e.code)} · ${e.questions}</button>`).join("")}</div>
    <div id="libTree" style="margin:.6rem 0"></div>
    <div class="card" style="padding:1rem 1.15rem;margin-bottom:1rem"><div class="toolbar">
      <div style="flex:2"><label class="flabel">Search questions &amp; solutions</label>
        <input type="text" id="libQ" placeholder="e.g. entropy, semaphore, pendulum…"></div>
      <div><label class="flabel">Year</label><select id="libYear"><option value="">All years</option></select></div>
      <div><label class="flabel">Difficulty</label><select id="libDiff">
        <option value="">All levels</option><option value="1">Easy</option>
        <option value="2">Medium</option><option value="3">Hard</option></select></div>
      <div class="shrink"><button class="btn" id="libGo">Filter</button></div>
    </div></div>
    <div id="libList"><div class="skel"></div></div>`;
  document.querySelectorAll("[data-exam]").forEach(b => b.onclick = () => {
    LIB = { exam: parseInt(b.dataset.exam, 10), subject: null, topic: null, reload: null };
    viewLibrary();
  });
  renderLibTree(exams);
  const all = await api("/api/questions?exam=" + LIB.exam);
  const years = [...new Set(all.questions.map(q => q.year).filter(Boolean))].sort((a, b) => b - a);
  const yearSel = document.getElementById("libYear");
  if (yearSel) yearSel.innerHTML = `<option value="">All years</option>` +
    years.map(y => `<option>${y}</option>`).join("");
  async function load() {
    const p = new URLSearchParams();
    p.set("exam", LIB.exam);
    if (LIB.topic) p.set("topic", LIB.topic);
    else if (LIB.subject) p.set("subject", LIB.subject);
    const y = document.getElementById("libYear").value;
    const d = document.getElementById("libDiff").value;
    const s = document.getElementById("libQ").value.trim();
    if (y) p.set("year", y); if (d) p.set("difficulty", d); if (s) p.set("q", s);
    const list = document.getElementById("libList");
    list.innerHTML = `<div class="skel"></div>`;
    try {
      const r = await api("/api/questions?" + p.toString());
      list.innerHTML = `<p class="muted small" style="font-weight:650">${r.count} question(s)</p>`;
      if (!r.count) {
        list.innerHTML += emptyState("book", "No questions match those filters",
          "Try clearing the search or picking a different topic — the bank is curated and growing, so some corners are still thin.", null, null);
      }
      r.questions.forEach(q => list.appendChild(practiceCard(q, { showBookmark: !!USER })));
    } catch (e) { list.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  document.getElementById("libGo").onclick = load;
  document.getElementById("libQ").addEventListener("keydown", e => { if (e.key === "Enter") load(); });
  LIB.reload = load;
  load();
}
function renderLibTree(exams) {
  const ex = exams.find(e => e.id == LIB.exam);
  const tree = document.getElementById("libTree");
  if (!tree || !ex) return;
  let html = `<button class="chip ${!LIB.subject ? "sel" : ""}" data-subj="">All subjects</button>`;
  ex.subjects.forEach(s => {
    html += `<button class="chip ${LIB.subject == s.id && !LIB.topic ? "sel" : ""}" data-subj="${s.id}">${esc(s.name)} (${s.questions})</button>`;
  });
  if (LIB.subject) {
    const su = ex.subjects.find(s => s.id == LIB.subject);
    html += `<div style="margin-top:.35rem">` + su.topics.map(t =>
      `<button class="chip ${LIB.topic == t.id ? "sel" : ""}" data-topic="${t.id}">${esc(t.name)} (${t.questions})</button>`).join("") + `</div>`;
  }
  tree.innerHTML = html;
  tree.querySelectorAll("[data-subj]").forEach(b => b.onclick = () => {
    LIB.subject = b.dataset.subj ? parseInt(b.dataset.subj, 10) : null;
    LIB.topic = null; renderLibTree(exams); if (LIB.reload) LIB.reload();
  });
  tree.querySelectorAll("[data-topic]").forEach(b => b.onclick = () => {
    LIB.topic = parseInt(b.dataset.topic, 10); renderLibTree(exams); if (LIB.reload) LIB.reload();
  });
}

/* ---------------- Mock Test ---------------- */
let MOCK = null;
async function viewMock() {
  if (!USER) { needLogin("Mock tests", "Timed mocks save every attempt to your revision schedule and mistakes notebook."); return; }
  const exams = await loadExams();
  $app.innerHTML = `<p class="eyebrow">Exam-hall mode</p><h1>Mock Test</h1>
    <p class="muted">A timed set drawn across topics — 2 minutes per question.
    ${USER.plan === "free" ? "Free plan: 1 mock a day, up to 15 questions." : "Pro: unlimited mocks, full-paper mode."}</p>
    <div class="card"><div class="toolbar">
      <div><label class="flabel">Exam</label><select id="mkExam">${exams.map(e =>
        `<option value="${e.id}">${esc(e.name)} (${e.questions} PYQs)</option>`).join("")}</select></div>
      <div><label class="flabel">Subject (optional)</label><select id="mkSubject"><option value="">All subjects</option></select></div>
      <div><label class="flabel">Questions</label><select id="mkCount">
        <option>5</option><option>10</option><option selected>15</option>
        ${USER.plan === "pro" ? "<option>30</option><option>65</option>" : ""}</select></div>
      <div class="shrink"><button class="btn" id="mkStart">Start mock</button></div>
    </div><div id="mkMsg"></div></div><div id="mkSlot" style="margin-top:1rem"></div>`;
  const exSel = document.getElementById("mkExam");
  const suSel = document.getElementById("mkSubject");
  function fill() {
    const ex = exams.find(e => e.id == exSel.value);
    suSel.innerHTML = `<option value="">All subjects</option>` +
      ex.subjects.map(s => `<option value="${s.id}">${esc(s.name)} (${s.questions})</option>`).join("");
  }
  exSel.onchange = fill; fill();
  document.getElementById("mkStart").onclick = async () => {
    try {
      const body = { exam_id: parseInt(exSel.value, 10),
                     count: parseInt(document.getElementById("mkCount").value, 10) };
      if (suSel.value) body.subject_id = parseInt(suSel.value, 10);
      const r = await api("/api/mock", { method: "POST", body: JSON.stringify(body) });
      if (!r.questions.length) {
        document.getElementById("mkMsg").innerHTML =
          `<div class="feedback warn">No questions in that selection yet — try all subjects.</div>`;
        return;
      }
      MOCK = { qs: r.questions, answers: {}, idx: 0,
               left: r.questions.length * (r.seconds_per_question || 120), timer: null };
      renderMockRun();
      document.getElementById("mkSlot").scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      document.getElementById("mkMsg").innerHTML =
        `<div class="notice">${esc(e.message)} ${e.data && e.data.upgrade ? '<a href="#/pricing">See Pro →</a>' : ""}</div>`;
    }
  };
}
function fmtTime(s) {
  const m = Math.floor(s / 60), ss = s % 60;
  return m + ":" + String(ss).padStart(2, "0");
}
function renderMockRun() {
  const slot = document.getElementById("mkSlot");
  if (!slot || !MOCK) return;
  const q = MOCK.qs[MOCK.idx];
  const answered = Object.values(MOCK.answers).filter(v => v != null && v !== "").length;
  let html = `<div class="qcard"><div class="mock-head">
      <div><b>Mock test</b> <span class="muted small">· ${answered}/${MOCK.qs.length} answered</span></div>
      <span class="timer ${MOCK.left <= 60 ? "low" : ""}" id="mkTimer">${fmtTime(Math.max(0, MOCK.left))}</span></div>
    <div class="palette">${MOCK.qs.map((_, i) =>
      `<button data-pal="${i}" class="${MOCK.answers[i] != null && MOCK.answers[i] !== "" ? "answered" : ""} ${i === MOCK.idx ? "current" : ""}">${i + 1}</button>`).join("")}</div>
    <p class="muted small" style="font-weight:650">Question ${MOCK.idx + 1} of ${MOCK.qs.length}</p>
    ${tags(q)}<div class="qtext">${esc(q.question)}</div>`;
  if (q.type === "MCQ") {
    html += q.options.map((o, i) =>
      `<button class="opt ${MOCK.answers[MOCK.idx] === i ? "sel" : ""}" data-mopt="${i}"><span class="letter">${"ABCD"[i]}</span><span>${esc(o)}</span></button>`).join("");
  } else {
    html += `<input type="number" step="any" id="mkNat" placeholder="Numeric answer" value="${MOCK.answers[MOCK.idx] != null ? esc(MOCK.answers[MOCK.idx]) : ""}">`;
  }
  html += `<div class="qactions">
      <button class="btn secondary" id="mkPrev" ${MOCK.idx === 0 ? "disabled" : ""}>← Prev</button>
      <button class="btn secondary" id="mkNext" ${MOCK.idx === MOCK.qs.length - 1 ? "disabled" : ""}>Next →</button>
      <button class="btn" id="mkSubmit" style="margin-left:auto">Submit mock</button></div></div>`;
  slot.innerHTML = html;
  slot.querySelectorAll("[data-pal]").forEach(b => b.onclick = () => {
    saveMockAnswer(); MOCK.idx = parseInt(b.dataset.pal, 10); renderMockRun();
  });
  slot.querySelectorAll("[data-mopt]").forEach(b => b.onclick = () => {
    MOCK.answers[MOCK.idx] = parseInt(b.dataset.mopt, 10); renderMockRun();
  });
  const prev = document.getElementById("mkPrev"), next = document.getElementById("mkNext");
  if (prev) prev.onclick = () => { saveMockAnswer(); MOCK.idx -= 1; renderMockRun(); };
  if (next) next.onclick = () => { saveMockAnswer(); MOCK.idx += 1; renderMockRun(); };
  document.getElementById("mkSubmit").onclick = () => {
    saveMockAnswer();
    const left = MOCK.qs.length - Object.values(MOCK.answers).filter(v => v != null && v !== "").length;
    if (left > 0 && !confirm(`${left} question(s) unanswered. Submit anyway?`)) return;
    submitMock(false);
  };
  if (MOCK.timer) clearInterval(MOCK.timer);
  MOCK.timer = setInterval(() => {
    if (!MOCK) return;
    MOCK.left -= 1;
    const t = document.getElementById("mkTimer");
    if (t) {
      t.textContent = fmtTime(Math.max(0, MOCK.left));
      t.classList.toggle("low", MOCK.left <= 60);
    }
    if (MOCK.left <= 0) { clearInterval(MOCK.timer); submitMock(true); }
  }, 1000);
}
function saveMockAnswer() {
  if (!MOCK) return;
  const nat = document.getElementById("mkNat");
  if (nat) MOCK.answers[MOCK.idx] = nat.value === "" ? null : parseFloat(nat.value);
}
async function submitMock(auto) {
  if (!MOCK) return;
  saveMockAnswer();
  if (MOCK.timer) clearInterval(MOCK.timer);
  const items = MOCK.qs.map((q, i) => ({ question_id: q.id, chosen: MOCK.answers[i] != null ? MOCK.answers[i] : null }));
  const slot = document.getElementById("mkSlot");
  slot.innerHTML = `<div class="skel"></div>`;
  try {
    const r = await api("/api/mock/submit", { method: "POST", body: JSON.stringify({ items }) });
    MOCK = null;
    const pct = r.total ? Math.round(100 * r.score / r.total) : 0;
    slot.innerHTML = `<div class="card score-hero">
      <p class="eyebrow">${auto ? "Time up" : "Mock complete"}</p>
      <div class="big">${r.score}<span class="muted" style="font-size:1.6rem"> / ${r.total}</span></div>
      <h3>${pct}% — ${pct >= 70 ? "strong paper. Keep the streak." : pct >= 40 ? "solid base. The review below is where marks hide." : "tough paper. Every miss is now scheduled for revision."}</h3>
      <p class="muted">Wrong answers joined your revision schedule and
      <a href="#/mistakes">Mistakes notebook</a>.</p>
      <div class="qactions" style="justify-content:center">
        <a class="btn" href="#/revision">Revise now</a>
        <a class="btn secondary" href="#/stats">See stats</a></div></div>
      <h2>Review with solutions</h2>`;
    r.review.forEach(item => {
      const card = practiceCard(item.question, { showBookmark: true });
      const fb = document.createElement("div");
      fb.className = "feedback " + (item.correct ? "ok" : "no");
      fb.textContent = item.correct ? "You got this right."
        : "Your answer: " + (item.chosen == null ? "(skipped)"
            : item.question.type === "MCQ" ? "ABCD"[item.chosen] : item.chosen) + " — see the solution.";
      card.appendChild(fb);
      slot.appendChild(card);
    });
    slot.scrollIntoView({ behavior: "smooth" });
  } catch (e) { slot.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

/* ---------------- Mistakes / Bookmarks ---------------- */
async function viewMistakes() {
  if (!USER) { needLogin("Your mistakes notebook"); return; }
  $app.innerHTML = `<h1>Mistakes Notebook</h1><div class="skel"></div>`;
  const r = await api("/api/mistakes");
  let html = `<p class="eyebrow">Fix it once, it leaves the list</p><h1>Mistakes Notebook</h1>
    <p class="muted">${r.total} question(s) whose latest attempt was wrong.
    Answer one correctly here and it graduates out of this notebook.</p>`;
  if (r.capped) html += `<div class="notice">Showing the latest ${r.shown} of ${r.total} — the free plan caps this list at 20. <a href="#/pricing">Pro shows all →</a></div>`;
  $app.innerHTML = html;
  if (!r.questions.length) {
    $app.innerHTML += emptyState("check", "Notebook is empty — nice.",
      "No mistakes on record yet. Attempt some PYQs and this page will collect exactly what needs fixing.",
      "#/library", "Open the library");
    return;
  }
  r.questions.forEach(q => $app.appendChild(practiceCard(q, { showBookmark: true })));
}
async function viewBookmarks() {
  if (!USER) { needLogin("Bookmarks"); return; }
  $app.innerHTML = `<h1>Bookmarks</h1><div class="skel"></div>`;
  const r = await api("/api/bookmarks");
  $app.innerHTML = `<p class="eyebrow">Saved for later</p><h1>Bookmarks</h1>
    <p class="muted">${r.questions.length} saved question(s).</p>`;
  if (!r.questions.length) {
    $app.innerHTML += emptyState("star", "Nothing bookmarked yet",
      "Tap the ☆ on any question in the library or revision and it will wait for you here.",
      "#/library", "Browse questions");
    return;
  }
  r.questions.forEach(q => $app.appendChild(practiceCard(q, {
    showBookmark: true, onBookmark: () => viewBookmarks() })));
}

/* ---------------- Stats ---------------- */
async function viewStats() {
  if (!USER) { needLogin("Your stats"); return; }
  $app.innerHTML = `<h1>Your Stats</h1><div class="skel"></div>`;
  const s = await api("/api/stats");
  const maxDay = Math.max(1, ...s.activity_7d.map(d => d.attempts));
  const dayName = iso => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { weekday: "narrow" });
  let html = `<p class="eyebrow">From your real attempts — nothing estimated</p><h1>Your Stats</h1>
    <div class="grid cols4">
      <div class="card"><div class="stat-ico">${ICONS.book}</div>
        <div class="stat-num">${s.attempts}</div><div class="stat-label">total attempts</div></div>
      <div class="card"><div class="stat-ico">${ICONS.target}</div>
        <div class="stat-num">${s.accuracy == null ? "—" : s.accuracy + "%"}</div>
        <div class="stat-label">overall accuracy</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.flame}</div>
        <div class="stat-num">${s.streak}</div><div class="stat-label">day streak · ${s.due_count} due now</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.alert}</div>
        <div class="stat-num">${s.mistakes}</div><div class="stat-label">open mistakes · ${s.bookmarks} bookmarked</div></div>
    </div>
    <h2>Last 7 days</h2>
    <div class="card"><div class="activity">
      ${s.activity_7d.map(d => `<div class="day">
        <span class="dnum">${d.attempts || ""}</span>
        <div class="col ${d.attempts ? "" : "zero"}" style="height:${Math.max(4, Math.round(78 * d.attempts / maxDay))}px" title="${d.date}: ${d.attempts} attempts, ${d.correct} correct"></div>
        <span class="dlabel">${dayName(d.date)}</span></div>`).join("")}
    </div><p class="small muted" style="margin:.6rem 0 0">Attempts per day. Consistency beats weekend marathons — revision only works if you show up.</p></div>
    <h2>Accuracy by subject</h2>`;
  if (!s.per_subject.length) {
    html += emptyState("chart", "No attempts yet",
      "Your per-subject breakdown appears here after your first revision set or mock — it shows exactly which subject is costing you marks.",
      "#/revision", "Start today's revision");
  } else {
    html += `<div class="card">` + s.per_subject.map(p => `
      <div class="bar-row"><span><b>${esc(p.subject)}</b> <span class="muted small">${esc(p.exam)}</span></span>
      <span class="muted small">${p.correct}/${p.attempts} · <b>${p.accuracy}%</b></span>
      <div class="bar-track"><div class="bar-fill ${p.accuracy < 50 ? "low" : ""}" style="width:${p.accuracy}%"></div></div></div>`).join("") + `</div>`;
  }
  html += `<h2>Plan &amp; today's usage</h2><div class="card">
    Plan: <b>${esc(s.plan.toUpperCase())}</b> · Fresh revision sets used today: <b>${s.usage.fresh_sets}</b>
    · Mocks used today: <b>${s.usage.mocks}</b> · Topics studied so far: <b>${s.topics_studied}</b>
    ${s.plan === "free" ? '· <a href="#/pricing">See what Pro unlocks →</a>' : ""}</div>`;
  $app.innerHTML = html;
}

/* ---------------- Pricing ---------------- */
async function viewPricing() {
  const r = await api("/api/plans");
  const cur = r.current;
  const feat = (label, free, pro) =>
    `<tr><td>${label}</td><td>${free}</td><td class="yes">${pro}</td></tr>`;
  $app.innerHTML = `<p class="eyebrow">Simple, honest pricing</p><h1>Pricing</h1>
    <p class="muted">Start free — the library and daily revision habit cost nothing.
    Pro is ₹199/month, less than one test-series booklet.</p>
    <div class="grid cols2">
      <div class="card price-card"><h3>Free ${cur === "free" ? "· your plan" : ""}</h3>
        <div class="stat-num">₹0</div>
        <p class="muted">Full library with solutions, 2 fresh revision sets a day,
        unlimited due reviews, 1 mock a day, mistakes notebook (latest 20).</p>
        ${cur ? "" : `<a class="btn secondary" href="#/register">Create free account</a>`}</div>
      <div class="card price-card pro"><span class="pop">For serious aspirants</span>
        <h3>Pro ${cur === "pro" ? "· your plan" : ""}</h3>
        <div class="stat-num">₹199<span class="small muted">/month</span></div>
        <p class="muted">Unlimited fresh sets and mocks, full-paper mode (up to 100 questions),
        complete mistakes notebook. For the final stretch before the exam.</p>
        ${cur === "pro" ? `<p class="feedback ok">Pro is active on your account.</p>`
          : `<button class="btn" id="upBtn">Upgrade to Pro</button><div id="upMsg" style="margin-top:.6rem"></div>`}
      </div>
    </div>
    <div class="card" style="margin-top:1rem"><table class="price">
      <tr><th>Feature</th><th>Free</th><th>Pro</th></tr>
      ${feat("PYQ library with solutions", "Full access", "Full access")}
      ${feat("Fresh revision sets / day", "2", "Unlimited")}
      ${feat("Due-card reviews", "Unlimited", "Unlimited")}
      ${feat("Mock tests / day", "1 (up to 15 Qs)", "Unlimited, up to 100 Qs")}
      ${feat("Full-paper mode (65 Qs)", "—", "✓")}
      ${feat("Mistakes notebook", "Latest 20", "Complete")}
      ${feat("Bookmarks, streaks, stats", "✓", "✓")}
    </table>
    <p class="small muted" style="margin-top:.8rem"><b>Payments are not live yet.</b>
    Checkout opens the moment the founder's Razorpay account is connected — until then
    Pro cannot be purchased and nothing is charged. The Free plan is fully usable today.</p></div>`;
  const btn = document.getElementById("upBtn");
  if (btn) btn.onclick = async () => {
    const msg = document.getElementById("upMsg");
    if (!USER) { location.hash = "#/login"; return; }
    btn.disabled = true;
    try {
      const res = await api("/api/upgrade", { method: "POST", body: "{}" });
      USER = res.user; renderChrome();
      msg.innerHTML = `<div class="feedback ok">Pro activated${res.dev_mode ? " (local dev mode)" : ""}. Enjoy unlimited sets!</div>`;
      setTimeout(viewPricing, 900);
    } catch (e) {
      msg.innerHTML = `<div class="feedback warn">${esc(e.message)}</div>`;
      btn.disabled = false;
    }
  };
}

/* ---------------- Auth ---------------- */
function viewAuth(mode) {
  const isLogin = mode === "login";
  if (USER) { location.hash = "#/"; return; }
  $app.innerHTML = `<div class="auth-wrap"><div class="card">
    <div class="stat-ico" style="width:46px;height:46px;border-radius:13px">${ICONS.book}</div>
    <h1 style="font-size:1.7rem">${isLogin ? "Welcome back" : "Create your free account"}</h1>
    <p class="muted">${isLogin
      ? "Your revision schedule missed you. Pick up exactly where you left off."
      : "Free forever to start — daily revision sets, a daily mock, and your mistakes notebook. No card needed."}</p>
    <label class="flabel">Email</label>
    <input type="email" id="auEmail" autocomplete="email" placeholder="you@example.com">
    <label class="flabel">Password ${isLogin ? "" : "(6+ characters)"}</label>
    <input type="password" id="auPass" autocomplete="${isLogin ? "current-password" : "new-password"}" placeholder="••••••••">
    <div id="auErr" class="err" style="margin:.6rem 0"></div>
    <button class="btn big" id="auBtn" style="width:100%;justify-content:center">${isLogin ? "Log in" : "Sign up free"}</button>
    <p class="small muted" style="text-align:center;margin-top:1rem">${isLogin
      ? 'New here? <a href="#/register">Create an account</a>'
      : 'Already registered? <a href="#/login">Log in</a>'}</p>
  </div></div>`;
  const submit = async () => {
    const email = document.getElementById("auEmail").value;
    const password = document.getElementById("auPass").value;
    const btn = document.getElementById("auBtn");
    btn.disabled = true;
    try {
      const r = await api(isLogin ? "/api/login" : "/api/register", {
        method: "POST", body: JSON.stringify({ email, password }) });
      TOKEN = r.token; USER = r.user;
      localStorage.setItem("pyqverse_token", TOKEN);
      renderChrome();
      toast(isLogin ? "Welcome back!" : "Account created — let's revise.");
      location.hash = "#/";
      route_();
    } catch (e) {
      document.getElementById("auErr").textContent = e.message;
      btn.disabled = false;
    }
  };
  document.getElementById("auBtn").onclick = submit;
  document.getElementById("auPass").addEventListener("keydown", e => { if (e.key === "Enter") submit(); });
}

/* ---------------- Router ---------------- */
const ROUTES = {
  "/": viewHome, "/revision": viewRevision, "/library": viewLibrary,
  "/mock": viewMock, "/mistakes": viewMistakes, "/bookmarks": viewBookmarks,
  "/stats": viewStats, "/pricing": viewPricing,
  "/login": () => viewAuth("login"), "/register": () => viewAuth("register"),
};
async function route_() {
  if (MOCK && MOCK.timer) clearInterval(MOCK.timer);
  MOCK = null;
  renderChrome();
  const path = location.hash.replace(/^#/, "") || "/";
  const view = ROUTES[path] || viewLibrary;
  try { await view(); }
  catch (e) {
    $app.innerHTML = emptyState("alert", "Something went wrong", e.message, "#/", "Back to home");
  }
  renderChrome();
  window.scrollTo({ top: 0 });
}
window.addEventListener("hashchange", route_);
loadMe().then(route_);
