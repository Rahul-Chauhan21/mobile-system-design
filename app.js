import { FLOW_COLORS, parseFlows } from './flows.js';
import { TOPICS, HERO, KINDS, CATEGORIES, PHASES, PHASE_ORDER } from './topics.js';
// Loaded on first use, so it never slows down the first paint.
let confettiFn;
const confetti = (opts) => (confettiFn ||= import('https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/+esm').then((m) => m.default)).then((f) => f(opts));

const $ = (s, r = document) => r.querySelector(s);
const PALETTE = ['#f6d58e', '#d3e3f6', '#c4ebe2', '#f8ccd6', '#bfe0a3', '#ddd0f4', '#fbd3b5'];
const TOPIC_COLORS = Object.fromEntries(TOPICS.map((t, i) => [t.id, PALETTE[i % PALETTE.length]]));
const QUIZ_MAX = 10;
const quizLen = (t) => Math.min(t.quiz.length, QUIZ_MAX);
const NEW = '<span class="newchip">NEW</span>';
const isNewish = (t) => t.isNew || t.steps.some((s) => s.isNew);
const TAGS = { problem: 'Problem', technique: 'Technique', tradeoff: 'Trade-off', case: 'Case', recap: 'Recap', incident: '🔥 Incident', concept: 'Concept' };
const KEYS = { idea: ['✦', 'Key idea'], know: ['💡', 'Good to know'], warn: ['⚠️', 'Watch out'] };
const FLOW_NAMES = { req: 'request', res: 'response', push: 'push', sync: 'sync', hs: 'handshake', miss: 'miss', fail: 'failure' };
const byId = Object.fromEntries(TOPICS.map((t) => [t.id, t]));

// ── persistence ──────────────────────────────────────────────────
const KEY = 'msd-v1';
const S = Object.assign({ xp: 0, streak: 0, bestStreak: 0, seen: {}, best: {}, badges: {}, sound: true, dark: false }, JSON.parse(localStorage.getItem(KEY) || '{}'));
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

// ── stage ────────────────────────────────────────────────────────
// The 3D library is large, so the page text renders first and the stage loads
// right after. Until it arrives, calls are queued and replayed in order.
let realStage = null;
const stageQueue = [];
const stage = new Proxy({}, {
  get(_, k) {
    if (realStage) { const v = realStage[k]; return typeof v === 'function' ? v.bind(realStage) : v; }
    if (k === 'paused') return false;
    return (...args) => { stageQueue.push(() => realStage[k](...args)); };
  },
  set(_, k, v) { if (realStage) realStage[k] = v; else stageQueue.push(() => { realStage[k] = v; }); return true; },
});
function loadStage() {
  import('./scene.js').then(({ Stage }) => {
    realStage = new Stage();
    stageQueue.splice(0).forEach((call) => call());
  });
}
stage.onNodeClick = showNodeCard;
let stageTopic = null;
function useTopic(t) { if (stageTopic !== t) { stage.load(t); stageTopic = t; } }

// ── sound ────────────────────────────────────────────────────────
let actx;
function beep(notes, type = 'sine', vol = 0.08) {
  if (!S.sound) return;
  actx ||= new AudioContext();
  let t = actx.currentTime;
  notes.forEach(([f, d]) => {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d); t += d * 0.8;
  });
}
const sfx = {
  tick: () => beep([[660, 0.05]], 'triangle', 0.04),
  right: () => beep([[660, 0.1], [880, 0.1], [1320, 0.18]], 'triangle'),
  wrong: () => beep([[220, 0.16], [180, 0.22]], 'sawtooth', 0.04),
  win: () => beep([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]], 'triangle'),
};

// ── xp / hud ─────────────────────────────────────────────────────
const level = () => Math.floor(S.xp / 100) + 1;
function hud() {
  $('#xp').textContent = S.xp;
  $('#lvl').textContent = level();
  $('#lvlfill').style.width = `${S.xp % 100}%`;
  $('#streak').textContent = S.streak;
  $('#streakpill').classList.toggle('hot', S.streak >= 3);
  $('#sound').textContent = S.sound ? '🔊' : '🔈';
  $('#theme').textContent = S.dark ? '☀️' : '🌙';
}
function gainXP(n, x, y) {
  const before = level();
  S.xp += n; save(); hud();
  if (x !== undefined) {
    const el = document.createElement('div');
    el.className = 'floatxp'; el.textContent = `+${n} XP`;
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    document.body.appendChild(el); setTimeout(() => el.remove(), 1000);
  }
  if (level() > before) { sfx.win(); confetti({ particleCount: 80, spread: 70, origin: { y: 0.15, x: 0.85 } }); }
}

// ── node info popover ────────────────────────────────────────────
function showNodeCard(id, def, x, y) {
  const card = $('#nodecard');
  if (!id) { card.classList.remove('show'); return; }
  const k = KINDS[def.kind] || {};
  card.innerHTML = `<div class="nk">${k.icon || ''} ${k.name || def.kind}</div><h3>${def.label}${def.sub ? ` <small style="font-weight:400;color:var(--muted)">· ${def.sub}</small>` : ''}</h3><p>${def.info || ''}</p>`;
  card.classList.add('show');
  const w = 270, h = card.offsetHeight;
  card.style.left = `${Math.min(innerWidth - w - 10, x + 14)}px`;
  card.style.top = `${Math.min(innerHeight - h - 10, y + 14)}px`;
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#nodecard, .nlabel, canvas')) $('#nodecard').classList.remove('show'); });

// ── drawer ───────────────────────────────────────────────────────
function renderDrawer(curId) {
  $('#sheet').innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:12px"><b>Lessons</b><button class="iconbtn" id="dclose">✕</button></div>
    <div class="dlist">
      <a href="#/" class="${!curId ? 'cur' : ''}"><span>🏠</span> Home</a>
      ${CATEGORIES.map((c) => `<div class="dcat">${c.name}</div>` + TOPICS.filter((t) => t.cat === c.id).map((t) => `<a href="#/t/${t.id}/1" class="${curId === t.id ? 'cur' : ''}"><span>${t.emoji}</span><span class="dt">${shortTitle(t.title)}</span><span class="dn">${t.isNew ? NEW : isNewish(t) ? '<span class="newchip soft">+ NEW</span>' : ''}<span class="cnt">${S.badges[t.id] ? t.badge.emoji : `${(S.seen[t.id] || []).length}/${t.steps.length}`}</span></span></a>`).join('')).join('')}
      <div class="dcat">Practice</div>
      <a href="#/mock" class="${curId === 'mock' ? 'cur' : ''}"><span>⏱</span> 45-min mock <span class="dn">${NEW}</span></a>
      <a href="#/mix" class="${curId === 'mix' ? 'cur' : ''}"><span>🎲</span> 8-question drill</a>
    </div>
    <p style="font-size:12px;color:var(--muted);margin-top:18px">Your progress is saved in this browser only.</p>
    <button class="btn" id="resetp" style="font-size:12px;padding:6px 10px">Reset progress</button>`;
  $('#dclose').onclick = closeDrawer;
  $('#resetp').onclick = () => { if (confirm('Reset all XP, badges, and progress? This can’t be undone.')) { localStorage.removeItem(KEY); location.hash = '#/'; location.reload(); } };
  $('#sheet').querySelectorAll('a').forEach((a) => a.addEventListener('click', closeDrawer));
}
const openDrawer = () => { renderDrawer(current.topic); $('#drawer').classList.add('open'); };
const closeDrawer = () => $('#drawer').classList.remove('open');
$('#menu').onclick = openDrawer;
$('#drawer .scrim').onclick = closeDrawer;
$('#sound').onclick = () => { S.sound = !S.sound; save(); hud(); sfx.tick(); };
$('#theme').onclick = () => { S.dark = !S.dark; save(); applyTheme(); };
function applyTheme() { document.body.classList.toggle('dark', S.dark); stage.setTheme(S.dark); hud(); }

// ── router ───────────────────────────────────────────────────────
let current = { view: null, topic: null };
function route() {
  $('#nodecard').classList.remove('show');
  stopMock();
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 't' && byId[parts[1]]) {
    const t = byId[parts[1]];
    if (parts[2] === 'quiz') { const all = t.quiz.map((_, i) => ({ t: t.id, qi: i })); return startQuiz(t.id, all.length > QUIZ_MAX ? shuffle(all).slice(0, QUIZ_MAX) : all); }
    const i = Math.max(1, Math.min(t.steps.length, +parts[2] || 1)) - 1;
    return showLesson(t, i);
  }
  if (parts[0] === 'mock') {
    const t = byId[parts[1]];
    if (!t) {
      const pool = TOPICS.filter((x) => x.cat !== 'blocks' && x.id !== M?.t?.id);
      location.replace(`#/mock/${pool[Math.floor(Math.random() * pool.length)].id}`);
      return;
    }
    return startMock(t);
  }
  if (parts[0] === 'mix') {
    const all = TOPICS.flatMap((t) => t.quiz.map((_, qi) => ({ t: t.id, qi })));
    return startQuiz('mix', shuffle(all).slice(0, 8));
  }
  showHome();
}
addEventListener('hashchange', route);

function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ── home ─────────────────────────────────────────────────────────
function showHome() {
  current = { view: 'home', topic: null };
  const nb = Object.keys(S.badges).length;
  const seenAll = TOPICS.reduce((a, t) => a + (S.seen[t.id] || []).length, 0);
  const totalSteps = TOPICS.reduce((a, t) => a + t.steps.length, 0);
  $('#view').innerHTML = `
    <section class="hero card fadein">
      <div class="hero-text">
        <div class="eyebrow">Interactive 3D · Mobile Interview Prep</div>
        <h1>Design apps that <mark>scale</mark>, one step at a time.</h1>
        <p>${TOPICS.length} interactive lessons across app features, offline sync, SDKs, and core patterns. Watch requests move between components in 3D, click any component to see what it does, then test yourself with a quiz.</p>
        <div class="row">
          ${heroCta()}
          <a class="btn" href="#/mock">⏱ 45-min mock</a>
          <a class="btn" href="#/mix">🎲 8-question drill</a>
        </div>
        <div class="stats">
          <div class="stat"><b>${S.xp}</b><span>XP · Lv ${level()}</span></div>
          <div class="stat"><b>${seenAll}/${totalSteps}</b><span>Steps seen</span></div>
          <div class="stat"><b>${nb}/${TOPICS.length}</b><span>Badges</span></div>
          <div class="stat"><b>${S.bestStreak}</b><span>Best streak</span></div>
        </div>
      </div>
      <div class="hero-stage"><div class="scene-host" id="host"></div></div>
    </section>
    <section class="card preview fadein">
      <div class="eyebrow">Start here · interview framework & featured lessons</div>
      <div class="pgrid">
        <a href="#/mock"><b>⏱ Interview framework</b><span>Each step belongs to an interview phase: scope, API, architecture, deep dive, or wrap-up. Practice all five in a timed 45-minute mock interview.</span></a>
        <a href="#/t/stocks/1"><b>📈 Stock trading app</b><span>Live prices for the stocks on screen, fewer updates from the server, candle charts, and safe orders.</span></a>
        <a href="#/t/drive/1"><b>🗂️ Cloud drive app</b><span>Syncing the folder tree, uploading only changed blocks, instant version restores, and conflict copies.</span></a>
        <a href="#/t/blocks/1"><b>🧱 Building blocks</b><span>Core client architecture, plus a 10-question quiz drawn from a deck of 24.</span></a>
        <a href="#/t/video/8"><b>➕ Deeper steps</b><span>New steps in Video (prefetching and picture-in-picture), Pagination (cache layers), and Feed (instant likes).</span></a>
      </div>
    </section>
    ${CATEGORIES.map((c) => `<h2 class="sec">${c.name} <small>${c.blurb}</small></h2>
    <div class="grid">${TOPICS.filter((t) => t.cat === c.id).map(topicCard).join('')}</div>`).join('')}
    <h2 class="sec">Badges <small>score 80%+ on a lesson quiz to earn one</small></h2>
    <div class="badges">${TOPICS.map((t) => `<div class="bdg ${S.badges[t.id] ? '' : 'locked'}"><span class="be">${t.badge.emoji}</span><div><b>${t.badge.name}</b><small>${t.title}</small></div></div>`).join('')}</div>
    <p class="homefoot">Open source · <a href="https://github.com/Rahul-Chauhan21/mobile-system-design" target="_blank" rel="noopener">View the code on GitHub ↗</a></p>`;
  useTopic(HERO);
  stage.mount($('#host'), { zoom: false });
  stage.setStep(0);
  stage.resetView();
  setMetrics(null);
}
const glue = (title, chip) => { if (!chip) return title; const i = title.lastIndexOf(' '); return `${title.slice(0, i + 1)}<span class="nw">${title.slice(i + 1)}${chip}</span>`; };
const shortTitle = (s) => { const x = s.replace(/^Design (an? |the )?/, '').replace(/-/g, '\u2011'); return x[0].toUpperCase() + x.slice(1); };
function heroCta() {
  const t = byId[S.last];
  if (t) { const r = Math.min(t.steps.length, Math.max(...(S.seen[t.id] || [0])) + 1); return `<a class="btn primary" href="#/t/${t.id}/${r}">Continue: ${t.title} →</a>`; }
  return `<a class="btn primary" href="#/t/${TOPICS[0].id}/1">Start: ${TOPICS[0].title} →</a>`;
}
function nextTopic() { return TOPICS.find((t) => !S.badges[t.id]) || TOPICS[0]; }
function topicCard(t) {
  const seen = (S.seen[t.id] || []).length;
  const pct = Math.round((seen / t.steps.length) * 100);
  const best = S.best[t.id];
  const resume = Math.min(t.steps.length, Math.max(...(S.seen[t.id] || [0])) + 1);
  return `<a class="tcard card" href="#/t/${t.id}/${resume}" style="--c:${TOPIC_COLORS[t.id]}">
    ${S.badges[t.id] ? `<span class="tbadge" title="${t.badge.name}">${t.badge.emoji}</span>` : ''}
    <div class="temoji">${t.emoji}</div>
    <h3>${glue(t.title, t.isNew ? NEW : t.steps.some((s) => s.isNew) ? '<span class="newchip soft">+ NEW STEPS</span>' : '')}</h3><p>${t.subtitle}</p>
    <div class="row"><span class="chip c1">⏱ ${t.minutes} min</span><span class="chip c2">${t.level}</span><span class="chip c3">${t.steps.length} steps</span></div>
    <div class="prog"><i style="width:${pct}%"></i></div>
    <div class="tfoot"><span>${seen ? `${seen}/${t.steps.length} steps seen` : 'Not started'}</span><span>${best !== undefined ? `Quiz best ${best}/${quizLen(t)}` : 'Quiz not taken'}</span></div>
  </a>`;
}

// ── lesson shell ─────────────────────────────────────────────────
function shell(mode, t, title) {
  const key = `${mode}:${t?.id || 'mix'}`;
  if (current.shell === key) return false;
  const idx = TOPICS.indexOf(t);
  $('#view').innerHTML = `
    <div class="lesson">
      <section class="lmain">
        <div class="lhead">
          <div class="crumbs"><a href="#/">Lessons</a> / ${t ? `Lesson ${idx + 1} of ${TOPICS.length}` : 'Mixed practice'}${mode === 'quiz' ? ' / Quiz' : ''}</div>
          <div class="titlerow"><h1>${title}</h1>${t ? `${mode === 'quiz' ? '' : `<span class="chip c1">⏱ ${t.minutes} min</span>`}<span class="chip c2">${t.level}</span><span class="chip c3">${mode === 'quiz' ? `${quizLen(t)} questions` : `${t.steps.length} steps`}</span>` : ''}</div>
          <p class="sub">${t ? t.subtitle : `8 random questions drawn from all ${TOPICS.length} lessons. Keep your streak alive.`}</p>
        </div>
        <div class="stage card">
          <div class="metrics" id="metrics"></div>
          <div class="scene-host" id="host"></div>
          <div class="legend">${['req', 'res', 'push', 'sync', 'hs', 'fail'].map((k) => `<span><i style="background:${FLOW_COLORS[k]}"></i>${FLOW_NAMES[k]}</span>`).join('')}</div>
          <div class="hint">Drag to rotate · Scroll to zoom · Click a component for details</div>
          <div class="sctl">
            <button class="iconbtn" id="b-reset" title="Reset view">⤢</button>
            <button class="iconbtn" id="b-replay" title="Replay (R)">↻</button>
            <button class="iconbtn" id="b-pause" title="Pause (Space)">❚❚</button>
          </div>
        </div>
        <div class="stepper card" id="stepper"></div>
      </section>
      <aside class="side">
        <div class="card panel" id="panel"></div>
        <div class="card learn" id="learn"></div>
      </aside>
    </div>`;
  current.shell = key;
  stage.mount($('#host'));
  $('#b-reset').onclick = () => stage.resetView();
  $('#b-replay').onclick = () => { stage.replay(); setPaused(false); };
  $('#b-pause').onclick = () => setPaused(!stage.paused);
  setPaused(false);
  return true;
}
function setPaused(p) { stage.setPaused(p); const b = $('#b-pause'); if (b) b.textContent = p ? '▶' : '❚❚'; }
function setMetrics(m) {
  const el = $('#metrics'); if (!el) return;
  el.innerHTML = m ? Object.entries(m).map(([k, v]) => `<div class="metric"><span>${k}</span><b>${v}</b></div>`).join('') : '';
}

// ── lesson ───────────────────────────────────────────────────────
function showLesson(t, i) {
  const fresh = shell('lesson', t, t.title);
  current.view = 'lesson'; current.topic = t.id; current.step = i;
  if (fresh || stageTopic !== t) { useTopic(t); stage.resetView(); }
  stage.setStep(i);
  setPaused(false);
  const st = t.steps[i];
  // first visit xp
  const seen = (S.seen[t.id] ||= []);
  if (S.last !== t.id) { S.last = t.id; save(); }
  if (!seen.includes(i)) { seen.push(i); save(); gainXP(2); }
  setMetrics(st.metrics);
  const n = t.steps.length;
  const last = i === n - 1;
  const nextTitle = last ? '' : t.steps[i + 1].title.replace(/^Case: /, '');
  const [kIcon, kLabel] = KEYS[st.key?.type || 'idea'];
  $('#panel').innerHTML = `<div class="fadein">
    <div class="sphead"><span>STEP ${i + 1} / ${n} ${st.isNew ? NEW : ''}</span><span class="tag t-${st.tag}">${TAGS[st.tag].toUpperCase()}</span></div>
    <div class="phaselabel" style="--pc:${PHASES[st.phase].color}">Interview phase · <b>${PHASES[st.phase].name}</b> <i>${PHASES[st.phase].range}</i></div>
    <h2>${st.title}</h2>
    <div class="pbody">${st.body}</div>
    ${st.key ? `<div class="key k-${st.key.type}"><div class="ki">${kIcon}</div><div><div class="kl">${kLabel.toUpperCase()}</div>${st.key.text}</div></div>` : ''}
    <div class="nav">
      <a class="btn" href="#/t/${t.id}/${Math.max(1, i)}" ${i === 0 ? 'style="pointer-events:none;opacity:.45"' : ''}>← Back</a>
      ${last ? `<a class="btn primary" href="#/t/${t.id}/quiz">Take the quiz 🎯</a>` : `<a class="btn primary nextbtn" href="#/t/${t.id}/${i + 2}"><small>Next →</small><span>${nextTitle}</span></a>`}
    </div>
    <div class="keys"><kbd>←</kbd><kbd>→</kbd> step · <kbd>R</kbd> replay · <kbd>Space</kbd> pause</div>
  </div>`;
  const doneLearn = Math.floor((i / (n - 1)) * t.learn.length);
  $('#learn').innerHTML = `<h2>You’ll learn</h2>${t.learn.map((l, k) => `<label class="${k < doneLearn ? 'on' : ''}"><span class="cb">${k < doneLearn ? '✓' : ''}</span>${l}</label>`).join('')}`;
  const pct = (i / (n - 1)) * 100;
  $('#stepper').innerHTML = `<div class="sh"><span>In this lesson</span><span>Step ${i + 1} of ${n}</span></div>
    ${phaseBar(t, st.phase)}
    <div class="dots"><div class="fill" style="width:calc((100% - 28px) * ${pct / 100})"></div>
    ${t.steps.map((s, k) => `<button class="dot ${k < i ? 'done' : ''} ${k === i ? 'cur' : ''}" data-k="${k}" title="${s.title}"><b>${k + 1}</b></button>`).join('')}</div>
    <div class="dotcap" id="dotcap"><b>${i + 1}.</b> ${st.title}</div>`;
  const cap = $('#dotcap'), capNow = cap.innerHTML;
  $('#stepper').querySelectorAll('.dot').forEach((d) => {
    d.onclick = () => (location.hash = `#/t/${t.id}/${+d.dataset.k + 1}`);
    d.onmouseenter = d.onfocus = () => { const k = +d.dataset.k; cap.innerHTML = `<b>${k + 1}.</b> ${t.steps[k].title}`; cap.classList.toggle('peek', k !== i); };
    d.onmouseleave = d.onblur = () => { cap.innerHTML = capNow; cap.classList.remove('peek'); };
  });
  $('#stepper').querySelectorAll('.ph[data-k]').forEach((d) => (d.onclick = () => (location.hash = `#/t/${t.id}/${+d.dataset.k + 1}`)));
  sfx.tick();
}
function phaseBar(t, cur) {
  const ci = PHASE_ORDER.indexOf(cur);
  return `<div class="phasebar">${PHASE_ORDER.map((p, k) => {
    const first = t.steps.findIndex((s) => s.phase === p);
    const count = t.steps.filter((s) => s.phase === p).length;
    return `<button class="ph ${p === cur ? 'on' : k < ci ? 'past' : ''}" style="--pc:${PHASES[p].color}" ${first >= 0 ? `data-k="${first}"` : 'disabled'} title="${PHASES[p].name} · ${PHASES[p].range}"><b>${PHASES[p].short}</b><i>${count ? `${count} step${count > 1 ? 's' : ''}` : 'no steps'}</i><i>${PHASES[p].range}</i></button>`;
  }).join('')}</div>`;
}

// ── quiz ─────────────────────────────────────────────────────────
let Q = null;
function startQuiz(id, list) {
  const t = byId[id];
  current.shell = null;
  shell('quiz', t, t ? `${t.title} · Quiz` : '8-question drill 🎲');
  current.view = 'quiz'; current.topic = id;
  Q = { id, list: list.map((x) => ({ ...x, order: shuffle([0, 1, 2, 3]) })), i: 0, results: [], earned: 0 };
  renderQ();
}
function qTopic(item) { return byId[item.t]; }
function qRef(t, q) {
  if (q.ref && byId[q.ref.t]) return { topic: byId[q.ref.t], step: q.ref.step, cross: q.ref.t !== t.id };
  if (q.scene === null) return null;
  return { topic: t, step: q.scene ?? t.steps.length - 1, cross: false };
}
function sceneFor(item, stepIdx) {
  const t = qTopic(item);
  if (stageTopic !== t) { useTopic(t); stage.resetView(); }
  stage.setStep(stepIdx ?? t.steps.length - 1);
  setMetrics(null);
}
function renderQ() {
  const item = Q.list[Q.i];
  const t = qTopic(item), q = t.quiz[item.qi];
  sceneFor(item);
  $('#panel').innerHTML = `<div class="fadein">
    <div class="sphead"><span>QUESTION ${Q.i + 1} / ${Q.list.length}</span><span class="tag t-${q.kind}">${TAGS[q.kind].toUpperCase()}</span></div>
    ${Q.id === 'mix' ? `<div style="font-size:12px;color:var(--muted);margin-top:8px">${t.emoji} ${t.title}</div>` : ''}
    <h2>${q.q}</h2>
    <div class="opts">${item.order.map((oi, k) => `<button class="opt" data-oi="${oi}"><kbd>${k + 1}</kbd><span>${q.opts[oi]}</span></button>`).join('')}</div>
    <div id="explain"></div>
    <div class="nav"><button class="btn primary" id="qnext" disabled>${Q.i === Q.list.length - 1 ? 'See results 🏁' : 'Next question →'}</button></div>
    <div class="keys"><kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>Enter</kbd> next</div>
  </div>`;
  $('#panel').querySelectorAll('.opt').forEach((b) => (b.onclick = () => answer(+b.dataset.oi, b)));
  $('#qnext').onclick = nextQ;
  $('#learn').innerHTML = `<h2>Score so far</h2><div style="font-size:13px">${Q.results.filter(Boolean).length} correct · ${Q.results.filter((r) => !r).length} missed · +${Q.earned} XP</div>`;
  renderQDots();
}
function renderQDots() {
  const n = Q.list.length;
  $('#stepper').innerHTML = `<div class="sh"><span>Quiz</span><span>Question ${Math.min(Q.i + 1, n)} of ${n}</span></div>
    <div class="dots"><div class="fill" style="width:calc((100% - 28px) * ${n > 1 ? Math.min(Q.i, n - 1) / (n - 1) : 0})"></div>
    ${Q.list.map((_, k) => `<button class="dot ${Q.results[k] === true ? 'ok' : Q.results[k] === false ? 'bad' : ''} ${k === Q.i ? 'cur' : ''}" style="cursor:default"><b>${Q.results[k] === true ? '✓' : Q.results[k] === false ? '✕' : k + 1}</b><span></span></button>`).join('')}</div>`;
}
function answer(oi, btn) {
  const item = Q.list[Q.i];
  if (Q.results[Q.i] !== undefined) return;
  const t = qTopic(item), q = t.quiz[item.qi];
  const ok = oi === q.a;
  Q.results[Q.i] = ok;
  $('#panel').querySelectorAll('.opt').forEach((b) => {
    b.disabled = true;
    const o = +b.dataset.oi;
    if (o === q.a) b.classList.add('right');
    else if (b === btn) b.classList.add('wrong');
    else b.classList.add('dim');
  });
  const r = btn.getBoundingClientRect();
  if (ok) {
    S.streak++; S.bestStreak = Math.max(S.bestStreak, S.streak);
    const xp = 10 + (S.streak >= 3 ? 5 : 0);
    Q.earned += xp; gainXP(xp, r.right - 80, r.top);
    sfx.right();
    confetti({ particleCount: 40, spread: 55, startVelocity: 28, origin: { x: (r.left + r.width / 2) / innerWidth, y: r.top / innerHeight }, scalar: 0.8 });
  } else {
    S.streak = 0; save(); hud(); sfx.wrong();
  }
  const ref = qRef(t, q);
  const seeIt = ref
    ? `<span class="seeit">The scene now shows ${ref.cross ? `${ref.topic.title} · ` : ''}step ${ref.step + 1}: “${ref.topic.steps[ref.step].title}”. <a href="#/t/${ref.topic.id}/${ref.step + 1}">Review it</a></span>`
    : '';
  $('#explain').innerHTML = `<div class="explain"><b>${ok ? (S.streak >= 3 ? `✅ Correct! 🔥 ${S.streak} in a row` : '✅ Correct!') : '❌ Not quite.'}</b> ${q.why}${seeIt}</div>`;
  if (ref) {
    sceneFor({ t: ref.topic.id }, ref.step);
    setMetrics(ref.topic.steps[ref.step].metrics);
  }
  $('#qnext').disabled = false; $('#qnext').focus();
  renderQDots();
  $('#learn').innerHTML = `<h2>Score so far</h2><div style="font-size:13px">${Q.results.filter(Boolean).length} correct · ${Q.results.filter((x) => !x).length} missed · +${Q.earned} XP</div>`;
}
function nextQ() {
  if (Q.results[Q.i] === undefined) return;
  if (Q.i < Q.list.length - 1) { Q.i++; renderQ(); } else finishQuiz();
}
function finishQuiz() {
  const score = Q.results.filter(Boolean).length, n = Q.list.length;
  const t = byId[Q.id];
  let unlocked = false;
  if (t) {
    S.best[t.id] = Math.max(S.best[t.id] ?? 0, score);
    if (score >= Math.ceil(n * 0.8) && !S.badges[t.id]) { S.badges[t.id] = Date.now(); unlocked = true; gainXP(50); }
  }
  save();
  const pct = Math.round((score / n) * 100);
  const msg = pct === 100 ? (Q.id === 'mix' ? 'Perfect score across every lesson. 🏆' : 'Perfect score. You can explain this design end to end. 🏆') : pct >= 80 ? (Q.id === 'mix' ? 'Strong result. You know most of this material.' : 'Strong result. You know most of this design.') : pct >= 50 ? 'Almost there. Review what you missed, then try again.' : Q.id === 'mix' ? 'Review the missed lessons below and try another round.' : 'Review the missed steps and try again.';
  const idx = t ? TOPICS.indexOf(t) : -1;
  const nxt = t ? TOPICS[(idx + 1) % TOPICS.length] : nextTopic();
  $('#panel').innerHTML = `<div class="result fadein">
    <div class="sphead"><span>RESULTS</span><span class="tag t-recap">DONE</span></div>
    <div class="ring" style="--p:${pct}"><div>${score}/${n}</div></div>
    <h2 style="margin:4px 0">${msg}</h2>
    <p style="color:var(--muted);margin:4px 0 10px">+${Q.earned + (unlocked ? 50 : 0)} XP this round</p>
    ${unlocked ? `<div class="unlock"><span class="be">${t.badge.emoji}</span><b>Badge unlocked: ${t.badge.name}</b><div style="font-size:12px">+50 XP bonus</div></div>` : ''}
    <div class="nav" style="flex-wrap:wrap">
      <a class="btn" href="${location.hash}" id="retry">↻ Retry</a>
      ${t ? `<a class="btn" href="#/t/${t.id}/1">Review lesson</a>` : ''}
      ${t ? `<a class="btn primary" href="#/t/${nxt.id}/1" style="flex-basis:100%">Next: ${nxt.title} →</a>` : `<a class="btn primary" href="#/" style="flex-basis:100%">Pick a lesson →</a>`}
    </div></div>`;
  $('#retry').onclick = (e) => { e.preventDefault(); route(); };
  Q.i = n; renderQDots();
  const missed = Q.list.filter((_, k) => !Q.results[k]);
  $('#learn').innerHTML = missed.length
    ? `<h2>Review these</h2>${missed.map((it) => {
        const tt = qTopic(it), q = tt.quiz[it.qi], r = qRef(tt, q);
        if (!r) return `<label><span class="cb">•</span><span>${q.q}</span></label>`;
        return `<a class="rv" href="#/t/${r.topic.id}/${r.step + 1}"><span class="cb">↗</span><span>${q.q}${r.cross || !t ? `<small>${r.topic.title}</small>` : ''}</span></a>`;
      }).join('')}`
    : `<h2>Nothing to review</h2><div style="font-size:13px">You got every answer right. 🎉</div>`;
  if (score >= Math.ceil(n * 0.8)) {
    sfx.win();
    const end = Date.now() + 900;
    (function burst() { confetti({ particleCount: 6, angle: 60, spread: 60, origin: { x: 0 } }); confetti({ particleCount: 6, angle: 120, spread: 60, origin: { x: 1 } }); if (Date.now() < end) requestAnimationFrame(burst); })();
  }
}

// ── mock interview ───────────────────────────────────────────────
let M = null;
const TOTAL = PHASE_ORDER.reduce((a, p) => a + PHASES[p].minutes, 0) * 60;
const fmt = (sec) => `${String(Math.floor(Math.max(0, sec) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, sec) % 60)).padStart(2, '0')}`;
function stopMock() { if (M?.timer) clearInterval(M.timer); if (M) M.timer = null; }
function startMock(t) {
  current.shell = null;
  shell('mock', t, `Mock interview ⏱`);
  $('.crumbs').innerHTML = `<a href="#/">Lessons</a> / Mock interview`;
  $('.titlerow').innerHTML = `<h1>Mock interview</h1><span class="chip c1">⏱ 45 min · 5 phases</span>`;
  $('.lhead .sub').innerHTML = `Your prompt: <b>${t.title}</b>. Answer out loud, phase by phase, then compare with the lesson.`;
  current.view = 'mock'; current.topic = 'mock';
  useTopic(t); stage.resetView();
  M = { t, p: 0, elapsed: 0, running: false, timer: null, checks: {}, peek: false, done: false };
  renderMock();
}
function phaseStart(k) { return PHASE_ORDER.slice(0, k).reduce((a, p) => a + PHASES[p].minutes * 60, 0); }
function renderMock() {
  if (M.done) return renderMockDone();
  const { t } = M;
  const pid = PHASE_ORDER[M.p], ph = PHASES[pid];
  const found = t.steps.findIndex((s) => s.phase === pid);
  const stepIdx = found >= 0 ? found : t.steps.length - 1;
  stage.setStep(stepIdx); setMetrics(null);
  const budgetEnd = phaseStart(M.p + 1);
  const over = M.elapsed >= budgetEnd;
  const hints = t.steps.filter((s) => s.phase === pid).map((s) => s.title);
  const timerNote = over
    ? '⏰ Over time for this phase. Move on.'
    : M.p === 4
      ? 'Wrap up before 00:00'
      : `Finish this phase with ${fmt(TOTAL - budgetEnd)} left`;
  $('#panel').innerHTML = `<div>
    <div class="sphead"><span>PHASE ${M.p + 1} / 5</span><span class="tag" style="background:${ph.color};color:#2b2420">${ph.name.toUpperCase()}</span></div>
    <div class="prompt">🎙️ “${t.title}.”</div>
    <div class="timer ${over ? 'over' : ''}"><b id="mclock">${fmt(TOTAL - M.elapsed)}</b><span>${timerNote}</span></div>
    <div class="mchecks">${ph.checklist.map((c, k) => { const key = `${pid}${k}`; return `<label class="${M.checks[key] ? 'on' : ''}"><input type="checkbox" data-key="${key}" ${M.checks[key] ? 'checked' : ''}><span class="cb">${M.checks[key] ? '✓' : ''}</span>${c}</label>`; }).join('')}</div>
    <button class="btn" id="mpeek" style="width:100%;margin:6px 0 12px;font-size:12.5px">${M.peek ? '🙈 Hide' : '👀 Peek at'} this lesson’s ${ph.short.toLowerCase()} points</button>
    ${M.peek ? `<ul class="hints">${hints.length ? hints.map((h) => `<li>${h}</li>`).join('') : '<li>This lesson has no steps for this phase. Use the checklist instead.</li>'}</ul>` : ''}
    <div class="nav">
      <button class="btn" id="mplay">${M.running ? '❚❚ Pause' : M.elapsed ? '▶ Resume' : '▶ Start timer'}</button>
      <button class="btn primary" id="mnext">${M.p === 4 ? 'Finish 🏁' : `Next: ${PHASES[PHASE_ORDER[M.p + 1]].short} →`}</button>
    </div>
    <div class="keys">${found >= 0 ? `The scene shows this lesson’s first ${ph.name} step. <a href="#/t/${t.id}/${stepIdx + 1}">Open the model answer</a> to compare.` : `This lesson has no separate ${ph.name} step, so the scene shows the full design. <a href="#/t/${t.id}/1">Open the lesson</a> to compare.`}</div>
  </div>`;
  $('#panel').querySelectorAll('input[data-key]').forEach((c) => (c.onchange = () => { M.checks[c.dataset.key] = c.checked; sfx.tick(); renderMock(); }));
  $('#mpeek').onclick = () => { M.peek = !M.peek; renderMock(); };
  $('#mplay').onclick = toggleMock;
  $('#mnext').onclick = () => { if (M.p < 4) { M.p++; M.peek = false; sfx.tick(); renderMock(); } else { M.done = true; stopMock(); M.running = false; renderMock(); } };
  $('#learn').innerHTML = `<h2>How this works</h2><div style="font-size:13px;color:var(--muted)">Walk through the design out loud, as if an interviewer is listening. Check off each point as you cover it. The 45-minute bar shows how long each phase should take. <a href="#/mock">🎲 Different prompt</a></div>`;
  renderTimeline();
}
function renderTimeline() {
  const pct = Math.min(100, (M.elapsed / TOTAL) * 100);
  $('#stepper').innerHTML = `<div class="sh"><span>45-minute budget</span><span>${fmt(M.elapsed)} elapsed</span></div>
    <div class="timeline">${PHASE_ORDER.map((p, k) => `<div class="seg ${k === M.p ? 'on' : k < M.p ? 'past' : ''}" style="flex:${PHASES[p].minutes};--pc:${PHASES[p].color}"></div>`).join('')}<div class="needle" style="left:${pct}%"></div></div>
    <div class="tlegend">${PHASE_ORDER.map((p, k) => `<span class="${k === M.p ? 'on' : ''}" style="--pc:${PHASES[p].color}"><i></i>${PHASES[p].short} · ${PHASES[p].minutes} min</span>`).join('')}</div>`;
}
function toggleMock() {
  M.running = !M.running;
  if (M.running) {
    M.timer = setInterval(() => {
      M.elapsed++;
      const c = $('#mclock'); if (c) c.textContent = fmt(TOTAL - M.elapsed);
      if (M.elapsed >= TOTAL) { stopMock(); M.running = false; sfx.wrong(); renderMock(); }
      else if (M.elapsed === phaseStart(M.p + 1)) { sfx.wrong(); renderMock(); }
      else renderTimeline();
    }, 1000);
  } else stopMock();
  renderMock();
}
function renderMockDone() {
  const total = PHASE_ORDER.reduce((a, p) => a + PHASES[p].checklist.length, 0);
  const got = Object.values(M.checks).filter(Boolean).length;
  if (!M.rewarded) { M.rewarded = true; gainXP(20 + got * 2); if (got >= total * 0.8) { sfx.win(); confetti({ particleCount: 90, spread: 80 }); } }
  stage.setStep(M.t.steps.length - 1);
  $('#panel').innerHTML = `<div class="result fadein">
    <div class="sphead"><span>MOCK COMPLETE</span><span class="tag t-recap">DONE</span></div>
    <div class="ring" style="--p:${Math.round((got / total) * 100)}"><div>${got}/${total}</div></div>
    <h2 style="margin:4px 0">${got >= total * 0.8 ? 'You covered most of the checklist. 🎤' : 'Good run. Review the points you missed.'}</h2>
    <p style="color:var(--muted);margin:4px 0 12px">Time used ${fmt(M.elapsed)} of 45:00 · +${20 + got * 2} XP</p>
    <div class="nav" style="flex-wrap:wrap">
      <a class="btn primary" href="#/t/${M.t.id}/1" style="flex-basis:100%">Compare with the model answer →</a>
      <a class="btn" href="#/mock">🎲 New prompt</a>
    </div></div>`;
  const missed = PHASE_ORDER.flatMap((p) => PHASES[p].checklist.map((c, k) => [p, c, k]).filter(([pp, , k]) => !M.checks[`${pp}${k}`]));
  $('#learn').innerHTML = missed.length ? `<h2>Not covered</h2>${missed.map(([p, c]) => `<label><span class="cb"></span><span><b style="font-weight:700">${PHASES[p].short}:</b> ${c}</span></label>`).join('')}` : '<h2>Nothing missed</h2>';
  M.p = 5; renderTimeline();
}

// ── keyboard ─────────────────────────────────────────────────────
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input, textarea')) return;
  if (e.key === 'Escape') { closeDrawer(); $('#nodecard').classList.remove('show'); }
  if (current.view === 'lesson') {
    const t = byId[current.topic];
    if (e.key === 'ArrowRight') location.hash = current.step === t.steps.length - 1 ? `#/t/${t.id}/quiz` : `#/t/${t.id}/${current.step + 2}`;
    if (e.key === 'ArrowLeft' && current.step > 0) location.hash = `#/t/${t.id}/${current.step}`;
  }
  if (current.view === 'quiz' && e.key === 'ArrowLeft' && byId[current.topic]) { const t = byId[current.topic]; location.hash = `#/t/${t.id}/${t.steps.length}`; }
  if (current.view === 'lesson' || current.view === 'quiz' || current.view === 'mock') {
    if (e.key === 'r' || e.key === 'R') { stage.replay(); setPaused(false); }
    if (e.key === ' ' && !e.target.matches('button, a')) { e.preventDefault(); setPaused(!stage.paused); }
  }
  if (current.view === 'quiz' && Q && Q.i < Q.list.length) {
    const k = +e.key;
    if (k >= 1 && k <= 4) { const b = $('#panel').querySelectorAll('.opt')[k - 1]; if (b) answer(+b.dataset.oi, b); }
    if (e.key === 'Enter' && Q.results[Q.i] !== undefined) { e.preventDefault(); nextQ(); }
  }
});

// sanity check on content
TOPICS.forEach((t) => t.steps.forEach((s, i) => parseFlows(s.flows).forEach((f) => {
  if (!t.nodes[f.from] || !t.nodes[f.to]) console.warn(`[${t.id} step ${i + 1}] unknown node in flow`, f);
})));

applyTheme();
route();
// Start the 3D stage after the page has loaded and the browser is idle, so the
// text always paints first. Safari has no requestIdleCallback, so fall back to a timeout.
const startStage = () => (window.requestIdleCallback || ((f) => setTimeout(f, 1)))(loadStage, { timeout: 500 });
if (document.readyState === 'complete') startStage(); else addEventListener('load', startStage, { once: true });
