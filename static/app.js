"use strict";
/* PYQVerse SPA - framework-free, talks to the Flask JSON API. */
const $app = document.getElementById("app");
const $nav = document.getElementById("mainnav");
const $userbox = document.getElementById("userbox");

let TOKEN = localStorage.getItem("pyqverse_token") || null;
let USER = null;
let EXAMS = null; // cached /api/exams payload

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function diffName(d) { return { 1: "Easy", 2: "Medium", 3: "Hard" }[d] || "Medium"; }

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

const NAV = [
  ["/", "Dashboard"], ["/revision", "Revision"], ["/library", "PYQ Library"],
  ["/mock", "Mock Test"], ["/mistakes", "Mistakes"], ["/bookmarks", "Bookmarks"],
  ["/stats", "Stats"], ["/pricing", "Pricing"],
];
function renderChrome() {
  const route = location.hash.replace(/^#/, "") || "/";
  $nav.innerHTML = NAV.map(([p, label]) =>
    `<a href="#${p}" class="${route === p ? "active" : ""}">${label}</a>`).join("");
  if (USER) {
    $userbox.innerHTML =
      `<span>${esc(USER.email)}</span>` +
      `<span class="planbadge ${USER.plan === "pro" ? "" : "free"}">${esc(USER.plan)}</span>` +
      `<button class="btn secondary small" id="logoutBtn">Log out</button>`;
    document.getElementById("logoutBtn").onclick = () => {
      TOKEN = null; USER = null;
      localStorage.removeItem("pyqverse_token");
      renderChrome(); location.hash = "#/library";
    };
  } else {
    $userbox.innerHTML =
      `<a class="btn secondary small" href="#/login">Log in</a>` +
      `<a class="btn small" href="#/register">Sign up free</a>`;
  }
}

function needLogin(feature) {
  $app.innerHTML = `<div class="notice"><h1>${esc(feature)} needs an account</h1>
    <p>Creating an account is free — your attempts, revision schedule, mistakes and
    bookmarks are saved to you.</p>
    <p><a class="btn" href="#/register">Sign up free</a>
    <a class="btn secondary" href="#/login">Log in</a></p></div>`;
}

function tags(q) {
  return `<span class="tag">${esc(q.exam)}</span><span class="tag">${esc(q.subject)}</span>` +
    `<span class="tag">${esc(q.topic)}</span><span class="tag">${esc(q.year || "")}</span>` +
    `<span class="tag diff${q.difficulty}">${diffName(q.difficulty)}</span>` +
    `<span class="tag">${esc(q.type)}</span>`;
}
function answerLabel(q) {
  if (q.type === "MCQ" && q.options) {
    return "ABCD"[q.answer] + ". " + q.options[q.answer];
  }
  return String(q.answer);
}

/* A practice card: answer controls + on-demand solution.
   Used by Revision and Library (library hides the attempt wiring for guests). */
function practiceCard(q, opts) {
  opts = opts || {};
  const el = document.createElement("div");
  el.className = "qcard";
  let inner = tags(q) +
    (opts.showBookmark ? `<button class="iconbtn" data-act="bm" title="Bookmark">${q.bookmarked ? "★" : "☆"}</button>` : "") +
    `<div class="qtext">${esc(q.question)}</div>`;
  if (q.type === "MCQ") {
    inner += q.options.map((o, i) =>
      `<button class="opt" data-opt="${i}">${"ABCD"[i]}. ${esc(o)}</button>`).join("");
  } else {
    inner += `<input type="number" step="any" class="nat-input" placeholder="Your numeric answer">`;
  }
  inner += `<div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="btn small" data-act="check">Check answer</button>
      <button class="btn secondary small" data-act="solution">Show solution</button>
    </div><div class="slot"></div>`;
  el.innerHTML = inner;

  let chosen = null, solved = false;
  el.querySelectorAll("[data-opt]").forEach(btn => {
    btn.onclick = () => {
      chosen = parseInt(btn.dataset.opt, 10);
      el.querySelectorAll("[data-opt]").forEach(b => b.classList.toggle("sel", b === btn));
    };
  });
  const slot = el.querySelector(".slot");
  function revealSolution() {
    if (!slot.querySelector(".solution")) {
      const d = document.createElement("div");
      d.className = "solution";
      d.innerHTML = `<b>Answer: ${esc(answerLabel(q))}</b>\n${esc(q.solution || "")}`;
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
      if (opts.onBookmark) opts.onBookmark();
    } catch (e) { alert(e.message); }
  };
  el.querySelector('[data-act="check"]').onclick = async () => {
    if (!USER) { location.hash = "#/login"; return; }
    if (q.type === "NAT") {
      const v = el.querySelector(".nat-input").value;
      chosen = v === "" ? null : parseFloat(v);
    }
    if (chosen === null || chosen === undefined || Number.isNaN(chosen)) {
      alert("Pick an answer first."); return;
    }
    try {
      const r = await api("/api/attempt", {
        method: "POST", body: JSON.stringify({ question_id: q.id, chosen }) });
      solved = true;
      el.querySelectorAll("[data-opt]").forEach(b => {
        const i = parseInt(b.dataset.opt, 10);
        if (i === r.question.answer) b.classList.add("correct");
        else if (i === chosen) b.classList.add("wrong");
      });
      const fb = document.createElement("div");
      fb.className = "feedback " + (r.correct ? "ok" : "no");
      fb.textContent = r.correct
        ? "Correct! Next review in " + r.card.interval_days + " day(s), on " + r.card.due_date + "."
        : "Not quite — review scheduled tomorrow. Read the solution and try again in revision.";
      slot.appendChild(fb);
      revealSolution();
      if (opts.onAttempt) opts.onAttempt(r);
    } catch (e) { alert(e.message); }
  };
  return el;
}

/* ---------------- Dashboard ---------------- */
async function viewDashboard() {
  if (!USER) { needLogin("Your dashboard"); return; }
  $app.innerHTML = "<h1>Namaste, aspirant</h1><p class='muted'>Loading your day…</p>";
  const [stats, today, exams] = await Promise.all([
    api("/api/stats"), api("/api/study/today"), loadExams()]);
  const studied = today.topics;
  let html = `<h1>Today</h1><div class="grid cols3">
    <div class="card"><div class="stat-num">${stats.streak} 🔥</div><div class="stat-label">day streak</div></div>
    <div class="card"><div class="stat-num">${stats.due_count}</div><div class="stat-label">revision questions due</div></div>
    <div class="card"><div class="stat-num">${stats.accuracy == null ? "—" : stats.accuracy + "%"}</div>
    <div class="stat-label">overall accuracy (${stats.attempts} attempts)</div></div></div>`;
  html += `<h2>Studied today</h2>`;
  html += studied.length
    ? studied.map(t => `<span class="chip">${esc(t.subject)} · ${esc(t.name)}</span>`).join("")
    : `<p class="muted">Nothing marked yet. Tell us what you studied and today's revision set is built from it.</p>`;
  html += `<div class="card" style="margin-top:.8rem"><b>I studied this topic today:</b>
    <div class="toolbar" style="margin-top:.6rem">
      <div><label class="flabel">Exam</label><select id="stExam"></select></div>
      <div><label class="flabel">Subject</label><select id="stSubject"></select></div>
      <div><label class="flabel">Topic</label><select id="stTopic"></select></div>
      <div style="flex:0"><button class="btn" id="stBtn">Mark studied</button></div>
    </div><div id="stMsg"></div></div>`;
  html += `<p style="margin-top:1rem"><a class="btn" href="#/revision">Start today's revision →</a>
    <a class="btn secondary" href="#/library">Browse the PYQ library</a></p>`;
  $app.innerHTML = html;

  const exSel = document.getElementById("stExam");
  const suSel = document.getElementById("stSubject");
  const toSel = document.getElementById("stTopic");
  exSel.innerHTML = exams.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join("");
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
        `<div class="feedback ok">Marked. Your revision set now includes this topic — <a href="#/revision">revise now</a>.</div>`;
    } catch (e) { alert(e.message); }
  };
}

/* ---------------- Revision ---------------- */
let REV = { queue: [], idx: 0, done: 0 };
async function viewRevision() {
  if (!USER) { needLogin("Revision"); return; }
  $app.innerHTML = "<h1>Today's revision</h1><p class='muted'>Loading…</p>";
  let data;
  try { data = await api("/api/revision/today"); }
  catch (e) { $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  REV = { queue: [], idx: 0, done: 0 };
  data.due.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Due review" })));
  data.fresh.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Fresh · from today's topics" })));
  let html = `<h1>Today's revision</h1>
    <p class="muted">${data.due.length} due review(s) · ${data.fresh.length} fresh question(s).
    Due reviews are always unlimited${USER.plan === "free" ? "; the free plan includes 2 fresh sets a day" : ""}.</p>`;
  if (data.fresh_blocked) {
    html += `<div class="notice">Today's fresh set is part of Pro on the free plan limit —
      your first sets for today are used up. Due reviews still work, or
      <a href="#/pricing">go Pro for unlimited sets</a>.</div>`;
  }
  if (!REV.queue.length) {
    html += `<div class="card"><p>No revision waiting. Mark a topic as studied on the
      <a href="#/">dashboard</a> and a fresh set of 5 PYQs (easy / medium / hard mix)
      will be built from it.</p></div>`;
  }
  html += `<div class="progressbar" style="margin:.8rem 0"><div id="revBar" style="width:0%"></div></div>
    <div id="revSlot"></div>
    <div id="revFoot" style="margin-top:.6rem"></div>`;
  $app.innerHTML = html;
  renderRevStep();
}
function renderRevStep() {
  const slot = document.getElementById("revSlot");
  const foot = document.getElementById("revFoot");
  const bar = document.getElementById("revBar");
  if (!slot) return;
  if (REV.idx >= REV.queue.length) {
    bar.style.width = "100%";
    slot.innerHTML = `<div class="card"><h2>Session complete 🎉</h2>
      <p>You worked through ${REV.done} question(s). Correct answers push the next
      review further out (1 → 3 → 7 → 16… days); misses come back tomorrow.</p></div>`;
    foot.innerHTML = USER.plan === "pro" || true
      ? `<button class="btn" id="revMore">Get another fresh set</button>
         <a class="btn secondary" href="#/mistakes">Review mistakes</a>`
      : "";
    const more = document.getElementById("revMore");
    if (more) more.onclick = async () => {
      try {
        const r = await api("/api/revision/new", { method: "POST", body: "{}" });
        r.fresh.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Fresh set" })));
        renderRevStep();
      } catch (e) {
        foot.innerHTML = `<div class="notice">${esc(e.message)}
          ${e.data && e.data.upgrade ? ' <a href="#/pricing">See Pro</a>' : ""}</div>`;
      }
    };
    return;
  }
  const q = REV.queue[REV.idx];
  bar.style.width = Math.round(100 * REV.idx / REV.queue.length) + "%";
  slot.innerHTML = `<p class="muted small">Question ${REV.idx + 1} of ${REV.queue.length} · ${esc(q._kind)}</p>`;
  const card = practiceCard(q, {
    onAttempt: () => {
      REV.done += 1;
      foot.innerHTML = `<button class="btn" id="revNext">Next question →</button>`;
      document.getElementById("revNext").onclick = () => {
        REV.idx += 1; foot.innerHTML = ""; renderRevStep();
      };
    },
  });
  slot.appendChild(card);
  foot.innerHTML = "";
}

/* ---------------- PYQ Library ---------------- */
let LIB = { exam: null, subject: null, topic: null };
async function viewLibrary() {
  const exams = await loadExams();
  if (!LIB.exam) LIB.exam = exams[0].id;
  let html = `<h1>PYQ Library</h1>
    <p class="muted">Every question ships with its solution. Browsing is free for guests;
    ${USER ? "answer checking saves to your revision schedule." : '<a href="#/login">log in</a> to save attempts.'}</p>
    <div id="libExams">${exams.map(e =>
      `<button class="chip ${e.id == LIB.exam ? "sel" : ""}" data-exam="${e.id}">${esc(e.name)} · ${e.questions}</button>`).join("")}</div>
    <div id="libTree" style="margin:.7rem 0"></div>
    <div class="toolbar">
      <div><label class="flabel">Search</label><input type="text" id="libQ" placeholder="e.g. entropy, semaphore, pendulum…"></div>
      <div><label class="flabel">Year</label><select id="libYear"><option value="">All years</option></select></div>
      <div><label class="flabel">Difficulty</label><select id="libDiff">
        <option value="">All</option><option value="1">Easy</option>
        <option value="2">Medium</option><option value="3">Hard</option></select></div>
      <div style="flex:0"><button class="btn" id="libGo">Filter</button></div>
    </div>
    <div id="libList"><p class="muted">Loading questions…</p></div>`;
  $app.innerHTML = html;
  document.querySelectorAll("[data-exam]").forEach(b => b.onclick = () => {
    LIB = { exam: parseInt(b.dataset.exam, 10), subject: null, topic: null };
    viewLibrary();
  });
  renderLibTree(exams);
  const years = new Set();
  const all = await api("/api/questions?exam=" + LIB.exam);
  all.questions.forEach(q => years.add(q.year));
  document.getElementById("libYear").innerHTML = `<option value="">All years</option>` +
    [...years].sort((a, b) => b - a).map(y => `<option>${y}</option>`).join("");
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
    list.innerHTML = "<p class='muted'>Loading…</p>";
    try {
      const r = await api("/api/questions?" + p.toString());
      list.innerHTML = `<p class="muted small">${r.count} question(s)</p>`;
      if (!r.count) list.innerHTML += `<div class="card">No questions match. Try clearing a filter.</div>`;
      r.questions.forEach(q => list.appendChild(
        practiceCard(q, { showBookmark: !!USER })));
    } catch (e) { list.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  document.getElementById("libGo").onclick = load;
  document.getElementById("libQ").addEventListener("keydown", e => {
    if (e.key === "Enter") load();
  });
  LIB.reload = load;
  load();
}
function renderLibTree(exams) {
  const ex = exams.find(e => e.id == LIB.exam);
  const tree = document.getElementById("libTree");
  let html = `<button class="chip ${!LIB.subject ? "sel" : ""}" data-subj="">All subjects</button>`;
  ex.subjects.forEach(s => {
    html += `<button class="chip ${LIB.subject == s.id && !LIB.topic ? "sel" : ""}" data-subj="${s.id}">${esc(s.name)} (${s.questions})</button>`;
  });
  if (LIB.subject) {
    const su = ex.subjects.find(s => s.id == LIB.subject);
    html += `<div style="margin-top:.4rem">` + su.topics.map(t =>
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
  if (!USER) { needLogin("Mock tests"); return; }
  const exams = await loadExams();
  let html = `<h1>Mock Test</h1>
    <p class="muted">A timed set drawn across topics. ${USER.plan === "free"
      ? "Free plan: 1 mock a day, up to 15 questions." : "Pro: unlimited mocks, full-paper mode available."}</p>
    <div class="card"><div class="toolbar">
      <div><label class="flabel">Exam</label><select id="mkExam">${exams.map(e =>
        `<option value="${e.id}">${esc(e.name)}</option>`).join("")}</select></div>
      <div><label class="flabel">Subject (optional)</label><select id="mkSubject"><option value="">All subjects</option></select></div>
      <div><label class="flabel">Questions</label><select id="mkCount">
        <option>5</option><option>10</option><option selected>15</option>
        ${USER.plan === "pro" ? "<option>30</option><option>65</option>" : ""}</select></div>
      <div style="flex:0"><button class="btn" id="mkStart">Start mock</button></div>
    </div><div id="mkMsg"></div></div><div id="mkSlot"></div>`;
  $app.innerHTML = html;
  const exSel = document.getElementById("mkExam");
  const suSel = document.getElementById("mkSubject");
  function fill() {
    const ex = exams.find(e => e.id == exSel.value);
    suSel.innerHTML = `<option value="">All subjects</option>` +
      ex.subjects.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("");
  }
  exSel.onchange = fill; fill();
  document.getElementById("mkStart").onclick = async () => {
    try {
      const body = { exam_id: parseInt(exSel.value, 10),
                     count: parseInt(document.getElementById("mkCount").value, 10) };
      if (suSel.value) body.subject_id = parseInt(suSel.value, 10);
      const r = await api("/api/mock", { method: "POST", body: JSON.stringify(body) });
      if (!r.questions.length) {
        document.getElementById("mkMsg").innerHTML = `<p class="err">No questions in that selection yet.</p>`;
        return;
      }
      MOCK = { qs: r.questions, answers: {}, idx: 0,
               left: r.questions.length * (r.seconds_per_question || 120), timer: null };
      renderMockRun();
    } catch (e) {
      document.getElementById("mkMsg").innerHTML =
        `<div class="notice">${esc(e.message)} ${e.data && e.data.upgrade ? '<a href="#/pricing">See Pro</a>' : ""}</div>`;
    }
  };
}
function fmtTime(s) {
  const m = Math.floor(s / 60), ss = s % 60;
  return m + ":" + String(ss).padStart(2, "0");
}
function renderMockRun() {
  const slot = document.getElementById("mkSlot");
  const q = MOCK.qs[MOCK.idx];
  let html = `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center">
      <b>Mock test</b><span class="timer" id="mkTimer">${fmtTime(MOCK.left)}</span></div>
    <div class="palette">${MOCK.qs.map((_, i) =>
      `<button data-pal="${i}" class="${MOCK.answers[i] != null && MOCK.answers[i] !== "" ? "answered" : ""} ${i === MOCK.idx ? "current" : ""}">${i + 1}</button>`).join("")}</div>
    <p class="muted small">Question ${MOCK.idx + 1} of ${MOCK.qs.length}</p>
    ${tags(q)}<div class="qtext">${esc(q.question)}</div>`;
  if (q.type === "MCQ") {
    html += q.options.map((o, i) =>
      `<button class="opt ${MOCK.answers[MOCK.idx] === i ? "sel" : ""}" data-mopt="${i}">${"ABCD"[i]}. ${esc(o)}</button>`).join("");
  } else {
    html += `<input type="number" step="any" id="mkNat" placeholder="Numeric answer" value="${MOCK.answers[MOCK.idx] != null ? esc(MOCK.answers[MOCK.idx]) : ""}">`;
  }
  html += `<div style="margin-top:.8rem;display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="btn secondary" id="mkPrev" ${MOCK.idx === 0 ? "disabled" : ""}>← Prev</button>
      <button class="btn secondary" id="mkNext" ${MOCK.idx === MOCK.qs.length - 1 ? "disabled" : ""}>Next →</button>
      <button class="btn" id="mkSubmit">Submit mock</button></div></div>`;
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
  document.getElementById("mkSubmit").onclick = () => submitMock(false);
  if (MOCK.timer) clearInterval(MOCK.timer);
  MOCK.timer = setInterval(() => {
    MOCK.left -= 1;
    const t = document.getElementById("mkTimer");
    if (t) t.textContent = fmtTime(Math.max(0, MOCK.left));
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
  try {
    const r = await api("/api/mock/submit", { method: "POST", body: JSON.stringify({ items }) });
    MOCK = null;
    let html = `<div class="card"><h2>${auto ? "Time up — " : ""}Score: ${r.score} / ${r.total}</h2>
      <p class="muted">Wrong answers joined your revision schedule and
      <a href="#/mistakes">Mistakes notebook</a>.</p></div>`;
    slot.innerHTML = html;
    r.review.forEach(item => {
      const card = practiceCard(item.question, {});
      const fb = document.createElement("div");
      fb.className = "feedback " + (item.correct ? "ok" : "no");
      fb.textContent = item.correct ? "You got this right."
        : "Your answer: " + (item.chosen == null ? "(skipped)" : item.chosen) + " — see the solution.";
      card.appendChild(fb);
      slot.appendChild(card);
    });
  } catch (e) { slot.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

/* ---------------- Mistakes / Bookmarks ---------------- */
async function viewMistakes() {
  if (!USER) { needLogin("Your mistakes notebook"); return; }
  $app.innerHTML = "<h1>Mistakes Notebook</h1><p class='muted'>Loading…</p>";
  const r = await api("/api/mistakes");
  let html = `<h1>Mistakes Notebook</h1><p class="muted">Questions whose latest attempt was wrong.
    Answering one correctly here removes it from this list.</p>`;
  if (r.capped) html += `<div class="notice">Showing ${r.shown} of ${r.total} mistakes — the free plan caps this list at 20. <a href="#/pricing">Pro shows all.</a></div>`;
  if (!r.questions.length) html += `<div class="card">No mistakes on record. Galtiyan hi nahi, toh seekhna kahan se — go attempt some PYQs!</div>`;
  $app.innerHTML = html;
  r.questions.forEach(q => $app.appendChild(practiceCard(q, { showBookmark: true })));
}
async function viewBookmarks() {
  if (!USER) { needLogin("Bookmarks"); return; }
  $app.innerHTML = "<h1>Bookmarks</h1><p class='muted'>Loading…</p>";
  const r = await api("/api/bookmarks");
  $app.innerHTML = `<h1>Bookmarks</h1>` +
    (r.questions.length ? "" : `<div class="card">Nothing bookmarked yet. Tap ☆ on any question in the library to save it here.</div>`);
  r.questions.forEach(q => $app.appendChild(practiceCard(q, {
    showBookmark: true, onBookmark: () => viewBookmarks() })));
}

/* ---------------- Stats ---------------- */
async function viewStats() {
  if (!USER) { needLogin("Your stats"); return; }
  const s = await api("/api/stats");
  let html = `<h1>Your Stats</h1><div class="grid cols3">
    <div class="card"><div class="stat-num">${s.attempts}</div><div class="stat-label">total attempts</div></div>
    <div class="card"><div class="stat-num">${s.accuracy == null ? "—" : s.accuracy + "%"}</div><div class="stat-label">accuracy</div></div>
    <div class="card"><div class="stat-num">${s.streak} 🔥</div><div class="stat-label">day streak · ${s.due_count} due now</div></div></div>
    <h2>Accuracy by subject</h2>`;
  if (!s.per_subject.length) html += `<div class="card">No attempts yet — your per-subject breakdown will appear here.</div>`;
  s.per_subject.forEach(p => {
    html += `<div class="bar-row"><span>${esc(p.exam)} · ${esc(p.subject)}</span>
      <span class="muted small">${p.correct}/${p.attempts} · ${p.accuracy}%</span>
      <div class="bar-track"><div class="bar-fill" style="width:${p.accuracy}%"></div></div></div>`;
  });
  html += `<h2>Today's plan usage</h2><div class="card">
    Fresh revision sets used: <b>${s.usage.fresh_sets}</b> · Mocks used: <b>${s.usage.mocks}</b>
    · Plan: <b>${esc(s.plan)}</b></div>`;
  $app.innerHTML = html;
}

/* ---------------- Pricing ---------------- */
async function viewPricing() {
  const r = await api("/api/plans");
  const cur = r.current;
  const feat = (label, free, pro) =>
    `<tr><td>${label}</td><td>${free}</td><td>${pro}</td></tr>`;
  $app.innerHTML = `<h1>Pricing</h1>
    <p class="muted">Start free. Pro is ₹199/month — less than one test-series booklet.</p>
    <div class="grid cols2">
      <div class="card"><h2>Free ${cur === "free" ? "· your plan" : ""}</h2>
        <div class="stat-num">₹0</div><p class="muted">For getting the habit started.</p></div>
      <div class="card"><h2>Pro ${cur === "pro" ? "· your plan" : ""}</h2>
        <div class="stat-num">₹199<span class="small muted">/month</span></div>
        <p class="muted">For serious aspirants in the final stretch.</p>
        ${cur === "pro" ? `<p class="feedback ok">Pro is active on your account.</p>`
          : `<button class="btn" id="upBtn">Upgrade to Pro</button><div id="upMsg" style="margin-top:.6rem"></div>`}
      </div>
    </div>
    <div class="card" style="margin-top:.9rem"><table class="price">
      <tr><th>Feature</th><th>Free</th><th>Pro</th></tr>
      ${feat("PYQ library with solutions", "Full access", "Full access")}
      ${feat("Fresh revision sets / day", "2", "Unlimited")}
      ${feat("Due-card reviews", "Unlimited", "Unlimited")}
      ${feat("Mock tests / day", "1 (up to 15 Qs)", "Unlimited, up to 100 Qs")}
      ${feat("Full-paper mode (65 Qs)", "—", "✓")}
      ${feat("Mistakes notebook", "Latest 20", "Complete")}
      ${feat("Bookmarks & streaks", "✓", "✓")}
    </table>
    <p class="small muted" style="margin-top:.7rem">Payments go live with the founder's Razorpay
    account — checkout opens the moment the payment gateway is connected. Until then Pro cannot
    be purchased; nothing is charged.</p></div>`;
  const btn = document.getElementById("upBtn");
  if (btn) btn.onclick = async () => {
    const msg = document.getElementById("upMsg");
    if (!USER) { location.hash = "#/login"; return; }
    try {
      const res = await api("/api/upgrade", { method: "POST", body: "{}" });
      USER = res.user; renderChrome();
      msg.innerHTML = `<div class="feedback ok">Pro activated${res.dev_mode ? " (local dev mode)" : ""}. Enjoy unlimited sets!</div>`;
      setTimeout(viewPricing, 900);
    } catch (e) {
      msg.innerHTML = `<div class="feedback warn">${esc(e.message)}</div>`;
    }
  };
}

/* ---------------- Auth ---------------- */
function viewAuth(mode) {
  const isLogin = mode === "login";
  $app.innerHTML = `<div class="formbox card"><h1>${isLogin ? "Welcome back" : "Create your account"}</h1>
    <label class="flabel">Email</label><input type="email" id="auEmail" autocomplete="email">
    <label class="flabel">Password</label><input type="password" id="auPass" autocomplete="${isLogin ? "current-password" : "new-password"}">
    <div id="auErr" class="err" style="margin:.5rem 0"></div>
    <button class="btn" id="auBtn" style="width:100%">${isLogin ? "Log in" : "Sign up free"}</button>
    <p class="small muted">${isLogin
      ? 'New here? <a href="#/register">Create an account</a>'
      : 'Already registered? <a href="#/login">Log in</a>'}</p></div>`;
  document.getElementById("auBtn").onclick = async () => {
    const email = document.getElementById("auEmail").value;
    const password = document.getElementById("auPass").value;
    try {
      const r = await api(isLogin ? "/api/login" : "/api/register", {
        method: "POST", body: JSON.stringify({ email, password }) });
      TOKEN = r.token; USER = r.user;
      localStorage.setItem("pyqverse_token", TOKEN);
      renderChrome(); location.hash = "#/";
    } catch (e) {
      document.getElementById("auErr").textContent = e.message;
    }
  };
}

/* ---------------- Router ---------------- */
const ROUTES = {
  "/": viewDashboard, "/revision": viewRevision, "/library": viewLibrary,
  "/mock": viewMock, "/mistakes": viewMistakes, "/bookmarks": viewBookmarks,
  "/stats": viewStats, "/pricing": viewPricing,
  "/login": () => viewAuth("login"), "/register": () => viewAuth("register"),
};
async function route() {
  if (MOCK && MOCK.timer) { clearInterval(MOCK.timer); }
  MOCK = null;
  renderChrome();
  const path = location.hash.replace(/^#/, "") || "/";
  const view = ROUTES[path] || viewLibrary;
  try { await view(); }
  catch (e) { $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  renderChrome();
}
window.addEventListener("hashchange", route);
loadMe().then(route);
