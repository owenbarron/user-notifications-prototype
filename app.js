import { renderShell, NAV, openDrawer, message, esc, $, $$ } from "./kit/shell.js";

// ---------- Data ----------
// Sample data: made-up clients, people, numbers and history.
const CLIENTS = [
  ["Pioneer State University", { Basic: 12800 }],
  ["Harbor Bay University", { Basic: 9100 }],
  ["Summit Valley University", { Basic: 4200 }],
  ["Cedar Ridge College", { Basic: 2900 }],
  ["Lakeshore College", { Basic: 2300 }],
  ["Redwood Coast University", { Basic: 2100 }],
  ["Granite Peak State", { Basic: 1800 }],
  ["Maple Hill College", { Basic: 1400 }],
  ["Riverbend University", { Basic: 1100 }],
  ["Northgate College", { Basic: 600 }],
  ["Brightwater Labs", { Basic: 300 }],
  ["The Willows at Fern Park", { Basic: 250 }],
  ["Seacliff Aquarium", { Basic: 150 }],
  ["Greenleaf Cafe Group", { Basic: 80, Hero: 6 }],
].map(([name, levels]) => ({ name, levels }));

const SEG_COST = 0.01; // example cost per SMS segment
const ME = "Alex Morgan";

// Small, stable per-client jitter so clients don't all reach the same share.
const jitter = (s, k) => { let h = 7; for (const c of s + k) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 0.8 + (h % 400) / 1000; };

function audience(f) {
  const clients = f.clients === "all" ? CLIENTS : CLIENTS.filter((c) => f.clients.includes(c.name));
  let total = 0; const out = { sms: 0, email: 0, push: 0, noConsent: 0, stop: 0, smsOff: 0, emailOff: 0, noApp: 0 };
  for (const c of clients) {
    let n = 0;
    for (const [lvl, cnt] of Object.entries(c.levels)) if (!f.levels.length || f.levels.includes(lvl)) n += cnt;
    let frac = 1;
    if (f.recentOn) frac = 0.55 * (1 - Math.exp(-(f.recentDays || 0) / 45)) * jitter(c.name, "r");
    if (f.outNow) frac = Math.min(frac, 0.07 * jitter(c.name, "o"));
    if (f.late) frac = Math.min(frac, 0.022 * jitter(c.name, "l"));
    n = Math.round(n * frac);
    total += n;
    const consent = Math.round(n * 0.36 * jitter(c.name, "c"));
    const stop = Math.round(consent * 0.05), smsOff = Math.round(consent * 0.04);
    out.noConsent += n - consent; out.stop += stop; out.smsOff += smsOff; out.sms += consent - stop - smsOff;
    const emailOff = Math.round(n * 0.04 * jitter(c.name, "e"));
    out.emailOff += emailOff; out.email += n - emailOff;
    const push = Math.round(n * 0.42 * jitter(c.name, "p"));
    out.noApp += n - push; out.push += push;
  }
  return { total, ...out };
}

// GSM-7 vs UCS-2 segment math (Twilio): 160/153 per segment, or 70/67 with emoji or other non-GSM characters.
const GSM = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
function smsInfo(text) {
  const gsm = GSM.test(text);
  const len = gsm ? [...text].reduce((n, ch) => n + ("^{}\\[~]|€".includes(ch) ? 2 : 1), 0) : [...text].length;
  const single = gsm ? 160 : 70, multi = gsm ? 153 : 67;
  const segments = len === 0 ? 0 : len <= single ? 1 : Math.ceil(len / multi);
  return { gsm, len, segments, limit: segments <= 1 ? single : segments * multi };
}

const fmt = (n) => Math.round(n).toLocaleString("en-US");
const money = (n) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CH = { sms: "SMS", email: "Email", push: "Push" };

function selectedClients(f) { return f.clients === "all" ? CLIENTS : CLIENTS.filter((c) => f.clients.includes(c.name)); }
function render(text, f, sample) {
  const longest = selectedClients(f).reduce((a, c) => (c.name.length > a.length ? c.name : a), "");
  const client = sample ? (selectedClients(f)[0]?.name || CLIENTS[0].name) : longest;
  return (text || "").replaceAll("{{firstName}}", sample ? "Jordan" : "Alexandrina1").replaceAll("{{clientName}}", client);
}

function audienceSummary(f) {
  const parts = [];
  if (f.clients === "all") parts.push("All clients");
  else if (f.clients.length <= 2) parts.push(f.clients.join(", "));
  else parts.push(`${f.clients.length} clients`);
  if (f.levels.length) parts.push(f.levels.join(", "));
  if (f.recentOn) parts.push(`Checked out in last ${f.recentDays} days`);
  if (f.outNow) parts.push("Has containers out");
  if (f.late) parts.push("Has late containers");
  return parts.join(" · ");
}
function titleOf(s) {
  const c = s.channels;
  if (c.email.on && c.email.subject) return c.email.subject;
  if (c.push.on && c.push.title) return c.push.title;
  const t = (c.sms.body || "").replace(/^USEFULL:\s*/, "");
  return t ? (t.length > 60 ? t.slice(0, 58) + "…" : t) : "Untitled message";
}
function snippetOf(s) {
  const c = s.channels;
  return (c.sms.on && c.sms.body) || (c.email.on && c.email.body) || (c.push.on && c.push.body) || "";
}

const blank = () => ({
  id: null, status: "draft", by: ME, at: "Dec 7, 2026, 11:05 AM",
  filters: { clients: "all", levels: [], recentOn: false, recentDays: 30, outNow: false, late: false },
  channels: { sms: { on: true, body: "USEFULL: " }, email: { on: false, subject: "", body: "" }, push: { on: false, title: "", body: "" } },
  when: { mode: "now", at: "2026-12-14T09:00" },
});

function seedCounts(s, sentShare = 1) {
  const a = audience(s.filters); s.counts = {};
  for (const k of Object.keys(CH)) if (s.channels[k].on) {
    const planned = a[k], sent = Math.round(planned * sentShare);
    s.counts[k] = { planned, sent, failed: sentShare === 1 ? Math.round(planned * (k === "sms" ? 0.011 : k === "email" ? 0.004 : 0.02)) : 0 };
  }
  if (s.channels.sms.on) s.counts.sms.segments = smsInfo(render(s.channels.sms.body, s.filters)).segments;
  return s;
}

let nextId = 6;
const SENDS = [
  { ...blank(), id: 1, at: "Dec 7, 2026, 10:58 AM",
    channels: { sms: { on: true, body: "USEFULL: Return stations at {{clientName}} are moving to North Dining Hall on Monday. Find them in the USEFULL app: usefull.us/download" },
      email: { on: false, subject: "", body: "" }, push: { on: false, title: "", body: "" } } },
  { ...blank(), id: 2, status: "scheduled", by: "Priya Shah", at: "Jan 5, 2027, 10:00 AM",
    channels: { sms: { on: false, body: "USEFULL: " },
      email: { on: true, subject: "We're updating our Terms of Service", body: "Hi {{firstName}},\n\nWe're updating the USEFULL Terms of Service on February 1. You can read the new terms at usefull.us/terms.\n\nIf you keep using USEFULL after February 1, the new terms apply." },
      push: { on: true, title: "Updated Terms of Service", body: "Our Terms of Service change on February 1. Read them at usefull.us/terms." } },
    when: { mode: "later", at: "2027-01-05T10:00" } },
  { ...blank(), id: 3, status: "interrupted", by: "Priya Shah", at: "Nov 24, 2026, 9:00 AM",
    filters: { clients: "all", levels: [], recentOn: true, recentDays: 60, outNow: false, late: false },
    channels: { sms: { on: true, body: "USEFULL: Please update the USEFULL app to keep checking out with your phone: usefull.us/download" },
      email: { on: false, subject: "", body: "" }, push: { on: true, title: "Update the USEFULL app", body: "Update now to keep checking out with your phone." } },
    stoppedAt: "Nov 24, 2026, 9:06 AM" },
  { ...blank(), id: 4, status: "sent", by: ME, at: "Oct 9, 2026, 11:20 AM",
    filters: { clients: ["Harbor Bay University"], levels: [], recentOn: false, recentDays: 30, outNow: true, late: false },
    channels: { sms: { on: true, body: "USEFULL: Return stations at Union Market are down today. Hold on to your containers; no late fees will be charged while they're down." },
      email: { on: false, subject: "", body: "" },
      push: { on: true, title: "Return stations down today", body: "Hold on to your containers. No late fees while the Union Market return stations are down." } } },
  { ...blank(), id: 5, at: "Sep 30, 2026, 3:12 PM",
    filters: { clients: ["Pioneer State University"], levels: [], recentOn: false, recentDays: 30, outNow: false, late: false },
    channels: { sms: { on: true, body: "Good news! USEFULL checkouts at Pioneer State are now free when returned within 2 days. After that, a $1/day late fee applies." },
      email: { on: false, subject: "", body: "" }, push: { on: false, title: "", body: "" } } },
];
SENDS.forEach((s) => seedCounts(s, s.status === "sent" ? 1 : 0));
const inter = SENDS.find((s) => s.status === "interrupted");
inter.counts.sms.sent = Math.round(inter.counts.sms.planned * 0.58);
inter.counts.push.sent = inter.counts.push.planned;

// ---------- Shell ----------
const WRENCH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.6 17.2a1.9 1.9 0 0 0 2.7 2.7l5.7-5.7a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>`;
const nav = structuredClone(NAV);
const tools = nav.flatMap((g) => g.items).find((i) => i.key === "settings");
Object.assign(tools, { key: "tools", label: "Tools", icon: WRENCH });
tools.children.push({ key: "user-notifications", label: "User Notifications", isNew: true });

const page = renderShell({ nav, active: "user-notifications", storageKey: "user-notifications",
  avatar: "AM", dataNote: "Sample data · not real customers" });

// ---------- Routing ----------
let listFilter = "All";
window.addEventListener("hashchange", route);
route();
function route() {
  const h = location.hash;
  const m = h.match(/^#edit-(\d+)$/);
  if (h === "#new") return drawComposer(blank());
  if (m) { const s = SENDS.find((x) => x.id === Number(m[1])); if (s) return drawComposer(structuredClone(s)); }
  drawList();
}

// ---------- List ----------
function statusTag(s) {
  if (s.status === "draft") return '<span class="ant-tag">Draft</span>';
  if (s.status === "scheduled") return '<span class="ant-tag ant-tag-processing">Scheduled</span>';
  if (s.status === "sent") return '<span class="ant-tag ant-tag-success">Sent</span>';
  if (s.status === "interrupted") return '<span class="ant-tag ant-tag-warning">Interrupted</span>';
  const pct = progressOf(s);
  return `<span class="ant-tag ant-tag-processing">Sending ${pct}%</span><span class="progress"><span style="width:${pct}%"></span></span>`;
}
function progressOf(s) {
  const p = Object.values(s.counts).reduce((a, c) => a + c.planned, 0);
  const d = Object.values(s.counts).reduce((a, c) => a + c.sent, 0);
  return p ? Math.floor((d / p) * 100) : 100;
}
function chanTags(s) {
  return `<div class="chan-tags">${Object.keys(CH).filter((k) => s.channels[k].on).map((k) =>
    `<span class="ant-tag">${CH[k]}${s.counts?.[k] ? ` · ${fmt(s.counts[k].planned)}` : ""}</span>`).join("")}</div>`;
}

function drawList() {
  const groups = { All: () => true, Drafts: (s) => s.status === "draft", Scheduled: (s) => s.status === "scheduled",
    Sent: (s) => ["sent", "sending", "interrupted"].includes(s.status) };
  const rows = SENDS.filter(groups[listFilter]);
  page.innerHTML = `
    <div class="page-header"><h2 class="ant-typography">User Notifications</h2>
      <button class="ant-btn ant-btn-primary" id="new">New message</button></div>
    <div class="list-toolbar">
      <div class="ant-segmented" id="lf">${Object.keys(groups).map((g) =>
        `<button class="ant-segmented-item ${g === listFilter ? "ant-segmented-item-selected" : ""}" data-g="${g}">${g}</button>`).join("")}</div>
    </div>
    <div class="ant-table-wrapper"><table class="ant-table">
      <thead><tr><th>Message</th><th>Recipients</th><th>Channels · people</th><th>Status</th><th>By</th><th>When</th></tr></thead>
      <tbody>${rows.map((s) => `<tr class="clickable" data-id="${s.id}">
        <td class="msg-cell"><div class="msg-title">${esc(titleOf(s))}</div><div class="msg-snippet">${esc(snippetOf(s))}</div></td>
        <td class="secondary">${esc(audienceSummary(s.filters))}</td>
        <td>${chanTags(s)}</td>
        <td class="nowrap">${statusTag(s)}</td>
        <td class="nowrap">${esc(s.by)}</td>
        <td class="nowrap secondary">${esc(s.at)}</td></tr>`).join("") || `<tr><td colspan="6"><div class="ant-empty">No messages</div></td></tr>`}</tbody>
    </table></div>`;
  $("#new").addEventListener("click", () => (location.hash = "#new"));
  $$("#lf [data-g]").forEach((b) => b.addEventListener("click", () => { listFilter = b.dataset.g; drawList(); }));
  $$("tr.clickable").forEach((tr) => tr.addEventListener("click", () => {
    const s = SENDS.find((x) => x.id === Number(tr.dataset.id));
    if (s.status === "draft") location.hash = `#edit-${s.id}`; else openLog(s);
  }));
}

// ---------- Send log drawer ----------
function openLog(s) {
  const f = s.filters;
  const countsRows = Object.entries(s.counts).map(([k, c]) => `<tr><td>${CH[k]}</td><td class="num">${fmt(c.planned)}</td>
    <td class="num">${s.status === "scheduled" ? "—" : fmt(c.sent)}</td><td class="num">${s.status === "scheduled" ? "—" : fmt(c.failed)}</td>
    <td class="num">${k === "sms" ? `${fmt(c.planned * c.segments)} seg · ${money(c.planned * c.segments * SEG_COST)}` : ""}</td></tr>`).join("");
  const msgs = [];
  if (s.channels.sms.on) msgs.push(["SMS", s.channels.sms.body]);
  if (s.channels.email.on) msgs.push([`Email · ${s.channels.email.subject}`, s.channels.email.body]);
  if (s.channels.push.on) msgs.push([`Push · ${s.channels.push.title}`, s.channels.push.body]);
  const left = s.status === "interrupted" ? s.counts.sms.planned - s.counts.sms.sent : 0;

  const footer = {
    scheduled: '<button class="ant-btn ant-btn-dangerous" id="cancel-send">Cancel send</button><span style="flex:1"></span><button class="ant-btn" id="dup">Duplicate</button><button class="ant-btn ant-btn-primary" id="edit">Edit</button>',
    interrupted: `<button class="ant-btn" id="dup">Duplicate</button><button class="ant-btn ant-btn-primary" id="resume">Resume · ${fmt(left)} left</button>`,
  }[s.status] || '<button class="ant-btn" id="dup">Duplicate</button>';

  const d = openDrawer({ title: titleOf(s), width: 720, extraHtml: statusTag(s), footerHtml: footer, bodyHtml: `
    ${s.status === "interrupted" ? `<div class="ant-alert ant-alert-warning" style="margin-bottom:24px"><div>
      Stopped ${esc(s.stoppedAt)} after ${fmt(s.counts.sms.sent)} of ${fmt(s.counts.sms.planned)} texts.
      Resuming sends only to the ${fmt(left)} people not yet texted.</div></div>` : ""}
    <div class="log-section"><dl class="ant-descriptions">
      <dt>${s.status === "scheduled" ? "Scheduled by" : "Sent by"}</dt><dd>${esc(s.by)}</dd>
      <dt>${s.status === "scheduled" ? "Sends" : "Started"}</dt><dd>${esc(s.at)}${s.status === "scheduled" ? " ET" : ""}</dd>
      <dt>Clients</dt><dd>${f.clients === "all" ? "All clients" : esc(f.clients.join(", "))}</dd>
      <dt>Membership level</dt><dd>${f.levels.length ? esc(f.levels.join(", ")) : "Any"}</dd>
      <dt>Activity</dt><dd>${[f.recentOn && `Checked out in last ${f.recentDays} days`, f.outNow && "Has containers checked out now", f.late && "Has late containers now"].filter(Boolean).join("<br>") || "Any"}</dd>
    </dl></div>
    <div class="log-section"><h4 class="ant-typography">People per channel</h4>
      <div class="ant-table-wrapper"><table class="ant-table small"><thead><tr><th>Channel</th><th class="num">Planned</th><th class="num">Sent</th><th class="num">Failed</th><th class="num">SMS cost</th></tr></thead>
      <tbody>${countsRows}</tbody></table></div></div>
    <div class="log-section"><h4 class="ant-typography">Message</h4>
      ${msgs.map(([k, v]) => `<div class="log-msg"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join("")}</div>` });

  d.el.querySelector("#dup")?.addEventListener("click", () => {
    const copy = structuredClone(s); Object.assign(copy, { id: nextId++, status: "draft", by: ME, at: "Dec 7, 2026, 11:05 AM", when: { mode: "now", at: copy.when.at } });
    SENDS.unshift(seedCounts(copy, 0)); d.close(); location.hash = `#edit-${copy.id}`;
  });
  d.el.querySelector("#edit")?.addEventListener("click", () => { d.close(); location.hash = `#edit-${s.id}`; });
  d.el.querySelector("#cancel-send")?.addEventListener("click", () => { s.status = "draft"; d.close(); drawList(); message("Scheduled send canceled. It's a draft again."); });
  d.el.querySelector("#resume")?.addEventListener("click", () => { d.close(); s.status = "sending"; s.at = "Dec 7, 2026, 11:06 AM"; drawList(); simulate(s); });
}

function simulate(s) {
  const tick = setInterval(() => {
    let done = true;
    for (const c of Object.values(s.counts)) {
      if (c.sent < c.planned) { done = false; c.sent = Math.min(c.planned, c.sent + Math.ceil(c.planned / 9)); }
    }
    if (done) {
      clearInterval(tick); s.status = "sent";
      for (const [k, c] of Object.entries(s.counts)) c.failed = Math.round(c.planned * (k === "sms" ? 0.011 : k === "email" ? 0.004 : 0.02));
      message("Send finished");
    }
    if (!location.hash || location.hash === "#") drawList();
  }, 450);
}

// ---------- Multi-select (antd Select mode="multiple") ----------
function multiSelect(host, { options, value, placeholder, onChange }) {
  let open = false, q = "";
  const draw = () => {
    host.innerHTML = `<div class="ant-select-multiple ${open ? "ant-select-focused" : ""}">
      ${value.map((v) => `<span class="ant-select-selection-item" title="${esc(v)}">${esc(v)}<button class="ant-select-selection-item-remove" data-rm="${esc(v)}" aria-label="Remove ${esc(v)}">✕</button></span>`).join("")}
      <input class="ant-select-selection-search" placeholder="${value.length ? "" : esc(placeholder)}" value="${esc(q)}" aria-label="${esc(placeholder)}">
      ${open ? `<div class="ant-select-dropdown">${options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())).map((o) =>
        `<div class="ant-select-item-option ${value.includes(o.label) ? "ant-select-item-option-selected" : ""}" data-opt="${esc(o.label)}">
          <span>${esc(o.label)}</span>${o.extra ? `<span class="ant-select-item-option-extra">${esc(o.extra)}</span>` : ""}</div>`).join("") || '<div class="ant-empty" style="padding:12px">No match</div>'}</div>` : ""}
    </div>`;
    const input = $("input", host);
    if (open) { input.focus(); input.setSelectionRange(q.length, q.length); }
    input.addEventListener("focus", () => { if (!open) { open = true; draw(); } });
    input.addEventListener("input", () => { q = input.value; draw(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !q && value.length) { value = value.slice(0, -1); onChange(value); draw(); }
      if (e.key === "Escape") { open = false; q = ""; draw(); }
    });
    $(".ant-select-multiple", host).addEventListener("mousedown", (e) => { if (e.target.closest("[data-rm],[data-opt]")) e.preventDefault(); });
    $(".ant-select-multiple", host).addEventListener("click", (e) => {
      const rm = e.target.closest("[data-rm]"), opt = e.target.closest("[data-opt]");
      if (rm) { value = value.filter((v) => v !== rm.dataset.rm); onChange(value); draw(); return; }
      if (opt) { const v = opt.dataset.opt; value = value.includes(v) ? value.filter((x) => x !== v) : [...value, v]; q = ""; onChange(value); draw(); return; }
      if (!open) { open = true; draw(); }
    });
  };
  const outside = (e) => { if (!host.isConnected) return document.removeEventListener("mousedown", outside); if (open && !host.contains(e.target)) { open = false; q = ""; draw(); } };
  document.addEventListener("mousedown", outside);
  draw();
}

// ---------- Composer ----------
function drawComposer(s) {
  const f = s.filters, c = s.channels;
  let testedKey = null, testedAt = null;
  const key = () => JSON.stringify(c);

  page.innerHTML = `
    <a class="back-link" id="back">← User Notifications</a>
    <div class="page-header"><h2 class="ant-typography">${s.id ? (s.status === "scheduled" ? "Edit scheduled message" : "Edit draft") : "New message"}</h2>
      <button class="ant-btn ant-btn-text" id="save-draft">Save draft</button></div>
    <div class="composer">
      <div class="composer-main">
        <section class="ant-card"><div class="ant-card-head">Recipients</div><div class="ant-card-body">
          <div class="filter-grid">
            <div class="lbl">Clients</div>
            <div>
              <div class="ant-radio-group" id="client-mode" style="margin-bottom:8px">
                <button class="ant-radio-button" data-v="all">All clients</button><button class="ant-radio-button" data-v="pick">Choose clients</button></div>
              <div id="client-select"></div>
            </div>
            <div class="lbl">Membership level</div><div id="level-select"></div>
            <div class="lbl">Activity</div>
            <div class="activity">
              <label class="ant-checkbox-wrapper"><input type="checkbox" id="recent-on"> Checked out in the last
                <input class="ant-input-number" type="number" min="1" max="365" id="recent-days"> days</label>
              <label class="ant-checkbox-wrapper"><input type="checkbox" id="out-now"> Has containers checked out now</label>
              <label class="ant-checkbox-wrapper"><input type="checkbox" id="late"> Has late containers now</label>
            </div>
          </div>
        </div></section>

        ${chanCard("sms", "SMS", `
          <div class="ant-form-item"><label class="ant-form-item-label" for="sms-body">Text</label>
            <textarea class="ant-input" id="sms-body" rows="4"></textarea>
            <div class="ant-form-item-extra"><span class="var-row" data-for="sms-body"></span><span class="counter nowrap" id="sms-counter"></span></div>
            <div class="counter over hidden" id="sms-warn" style="font-size:12px;margin-top:4px">Emoji or special characters: 70 characters per segment</div></div>`,
          `<div class="sms-preview"><div class="from">USEFULL · +1 (833) 555-0142</div><div class="sms-bubble" id="pv-sms"></div></div>`)}

        ${chanCard("email", "Email", `
          <div class="ant-form-item"><label class="ant-form-item-label" for="email-subject">Subject</label>
            <input class="ant-input" id="email-subject"></div>
          <div class="ant-form-item"><label class="ant-form-item-label" for="email-body">Body</label>
            <textarea class="ant-input" id="email-body" rows="7"></textarea>
            <div class="ant-form-item-extra"><span class="var-row" data-for="email-body"></span><span></span></div></div>`,
          `<div class="email-preview"><div class="subj" id="pv-email-subj"></div><div class="head"><img src="kit/logo.svg" alt="USEFULL"></div>
            <div class="body" id="pv-email-body"></div>
            <div class="foot" id="pv-email-foot"></div></div>`)}

        ${chanCard("push", "Push", `
          <div class="ant-form-item"><label class="ant-form-item-label" for="push-title">Title</label>
            <input class="ant-input" id="push-title" maxlength="50"></div>
          <div class="ant-form-item"><label class="ant-form-item-label" for="push-body">Body</label>
            <textarea class="ant-input" id="push-body" rows="3" maxlength="178"></textarea>
            <div class="ant-form-item-extra"><span class="var-row" data-for="push-body"></span><span id="push-counter"></span></div></div>`,
          `<div class="push-preview"><div class="push-banner"><div class="app-icon">U</div>
            <div class="app-row"><span>USEFULL</span><span>now</span></div><div class="t" id="pv-push-t"></div><div class="b" id="pv-push-b"></div></div></div>`)}

        <section class="ant-card"><div class="ant-card-head"><span>When<span class="ant-tag tag-nice">Nice to have</span></span></div><div class="ant-card-body">
          <div class="when-row">
            <div class="ant-radio-group" id="when-mode"><button class="ant-radio-button" data-v="now">Send now</button><button class="ant-radio-button" data-v="later">Schedule</button></div>
            <input class="ant-input" type="datetime-local" id="when-at"><span class="muted" id="when-tz">ET</span>
          </div>
        </div></section>
      </div>

      <aside class="ant-card reach"><div class="ant-card-body" id="reach"></div></aside>
    </div>`;

  // Fill values
  $("#recent-on").checked = f.recentOn; $("#recent-days").value = f.recentDays; $("#out-now").checked = f.outNow; $("#late").checked = f.late;
  $("#sms-body").value = c.sms.body; $("#email-subject").value = c.email.subject; $("#email-body").value = c.email.body;
  $$(".chan-card .ant-switch").forEach((sw) => {
    const on = c[sw.dataset.ch].on; sw.classList.toggle("ant-switch-checked", on); sw.setAttribute("aria-checked", on);
    sw.closest(".chan-card").classList.toggle("off", !on);
  });
  $("#push-title").value = c.push.title; $("#push-body").value = c.push.body; $("#when-at").value = s.when.at;
  $$(".var-row").forEach((el) => {
    el.innerHTML = `${["{{firstName}}", "{{clientName}}"].map((v) => `<button class="ant-btn ant-btn-sm" data-var="${v}">${v}</button>`).join("")}<span class="ant-tag tag-nice">Nice to have</span>`;
  });

  const drawClients = () => {
    $$("#client-mode .ant-radio-button").forEach((b) => b.classList.toggle("ant-radio-button-checked", (f.clients === "all") === (b.dataset.v === "all")));
    const host = $("#client-select");
    host.classList.toggle("hidden", f.clients === "all");
    if (f.clients !== "all") multiSelect(host, { options: CLIENTS.map((x) => ({ label: x.name, extra: fmt(Object.values(x.levels).reduce((a, b) => a + b, 0)) })),
      value: f.clients, placeholder: "Search clients", onChange: (v) => { f.clients = v; drawLevels(); update(); } });
  };
  const drawLevels = () => {
    const levels = [...new Set(selectedClients(f).flatMap((x) => Object.keys(x.levels)))];
    f.levels = f.levels.filter((l) => levels.includes(l));
    multiSelect($("#level-select"), { options: levels.map((l) => ({ label: l })), value: f.levels, placeholder: "Any level", onChange: (v) => { f.levels = v; update(); } });
  };
  const drawWhen = () => {
    $$("#when-mode .ant-radio-button").forEach((b) => b.classList.toggle("ant-radio-button-checked", b.dataset.v === s.when.mode));
    $("#when-at").classList.toggle("hidden", s.when.mode !== "later"); $("#when-tz").classList.toggle("hidden", s.when.mode !== "later");
  };
  drawClients(); drawLevels(); drawWhen();

  // Events
  $("#back").addEventListener("click", () => (location.hash = ""));
  $$("#client-mode .ant-radio-button").forEach((b) => b.addEventListener("click", () => {
    f.clients = b.dataset.v === "all" ? "all" : (Array.isArray(f.clients) ? f.clients : []); drawClients(); drawLevels(); update();
  }));
  $("#recent-on").addEventListener("change", (e) => { f.recentOn = e.target.checked; update(); });
  $("#recent-days").addEventListener("input", (e) => { f.recentDays = Math.max(1, Number(e.target.value) || 1); if (!f.recentOn) { f.recentOn = true; $("#recent-on").checked = true; } update(); });
  $("#out-now").addEventListener("change", (e) => { f.outNow = e.target.checked; update(); });
  $("#late").addEventListener("change", (e) => { f.late = e.target.checked; update(); });
  $$(".chan-card .ant-switch").forEach((sw) => sw.addEventListener("click", () => {
    const k = sw.dataset.ch; c[k].on = !c[k].on;
    sw.classList.toggle("ant-switch-checked", c[k].on); sw.setAttribute("aria-checked", c[k].on);
    sw.closest(".chan-card").classList.toggle("off", !c[k].on); update();
  }));
  const bind = (id, obj, prop) => $(id).addEventListener("input", (e) => { obj[prop] = e.target.value; update(); });
  bind("#sms-body", c.sms, "body"); bind("#email-subject", c.email, "subject"); bind("#email-body", c.email, "body");
  bind("#push-title", c.push, "title"); bind("#push-body", c.push, "body");
  $$("[data-var]").forEach((b) => b.addEventListener("click", () => {
    const ta = $("#" + b.closest(".var-row").dataset.for), v = b.dataset.var;
    const at = ta.selectionStart ?? ta.value.length;
    ta.value = ta.value.slice(0, at) + v + ta.value.slice(ta.selectionEnd ?? at);
    ta.dispatchEvent(new Event("input")); ta.focus(); ta.setSelectionRange(at + v.length, at + v.length);
  }));
  $$("#when-mode .ant-radio-button").forEach((b) => b.addEventListener("click", () => { s.when.mode = b.dataset.v; drawWhen(); update(); }));
  $("#when-at").addEventListener("input", (e) => { s.when.at = e.target.value; update(); });
  $("#save-draft").addEventListener("click", () => { saveAs(s, "draft"); message("Draft saved"); location.hash = ""; });

  function problems(a) {
    const p = [];
    const on = Object.keys(CH).filter((k) => c[k].on);
    if (!on.length) p.push("Turn on at least one channel");
    if (f.clients !== "all" && !f.clients.length) p.push("Choose at least one client");
    if (c.sms.on && c.sms.body.replace(/^USEFULL:\s*$/, "").trim() === "") p.push("SMS text is empty");
    if (c.email.on && (!c.email.subject.trim() || !c.email.body.trim())) p.push("Email needs a subject and body");
    if (c.push.on && (!c.push.title.trim() || !c.push.body.trim())) p.push("Push needs a title and body");
    if (on.length && on.every((k) => !a[k])) p.push("No one matches");
    return p;
  }

  function update() {
    const a = audience(f);
    // previews and counters
    const sms = smsInfo(render(c.sms.body, f));
    $("#sms-counter").textContent = `${sms.len} / ${sms.limit} · ${sms.segments} segment${sms.segments === 1 ? "" : "s"}`;
    $("#sms-counter").classList.toggle("over", sms.segments > 1);
    $("#sms-warn").classList.toggle("hidden", sms.gsm);
    $("#pv-sms").innerHTML = c.sms.body.trim() ? esc(render(c.sms.body, f, true)) : '<span class="empty-preview">Text</span>';
    $("#pv-email-subj").innerHTML = c.email.subject ? esc(render(c.email.subject, f, true)) : '<span class="empty-preview">Subject</span>';
    $("#pv-email-body").innerHTML = c.email.body.trim() ? render(c.email.body, f, true).split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join("") : '<span class="empty-preview">Body</span>';
    $("#pv-email-foot").textContent = `USEFULL · ${selectedClients(f)[0]?.name || CLIENTS[0].name} · Email preferences · Unsubscribe`;
    $("#pv-push-t").innerHTML = c.push.title ? esc(render(c.push.title, f, true)) : '<span class="empty-preview">Title</span>';
    $("#pv-push-b").innerHTML = c.push.body ? esc(render(c.push.body, f, true)) : '<span class="empty-preview">Body</span>';
    $("#push-counter").textContent = `${c.push.body.length} / 178`;

    // reach panel
    const people = Math.round(a.total * (1 - (Object.keys(CH).filter((k) => c[k].on).reduce((x, k) => x * (1 - (a.total ? a[k] / a.total : 0)), 1))));
    const segs = c.sms.on ? a.sms * sms.segments : 0;
    const probs = problems(a);
    const tested = testedKey === key();
    const btnLabel = s.when.mode === "later" ? "Review and schedule" : "Review and send";
    const why = { sms: `${fmt(a.noConsent)} no SMS consent · ${fmt(a.stop)} texted STOP · ${fmt(a.smsOff)} turned SMS off`,
      email: `${fmt(a.emailOff)} turned email off`, push: `${fmt(a.noApp)} no app or push off` };
    $("#reach").innerHTML = `
      <div class="ant-statistic-title">Match these filters</div>
      <div class="reach-total"><div class="ant-statistic-content">${fmt(a.total)}</div><span class="muted">people</span></div>
      ${Object.keys(CH).map((k) => `<div class="reach-chan ${c[k].on ? "" : "off"}">
        <div class="row"><span class="name">${CH[k]}</span><span class="num">${c[k].on ? fmt(a[k]) : "Off"}</span></div>
        ${c[k].on ? `<div class="why">${why[k]}</div>` : ""}
        ${k === "sms" && c.sms.on ? `<div class="cost"><span>${fmt(segs)} segments</span><span>≈ ${money(segs * SEG_COST)}</span></div>` : ""}
      </div>`).join("")}
      <div class="reach-chan"><div class="row"><span class="name">Reached by at least one</span><span class="num">${fmt(people)}</span></div></div>
      <div class="reach-actions">
        <button class="ant-btn" id="test" ${probs.length ? "disabled" : ""}>Send test to me</button>
        <button class="ant-btn ant-btn-primary" id="review" ${probs.length || !tested ? "disabled" : ""}>${btnLabel}</button>
        <div class="state ${tested && !probs.length ? "ok" : ""}">${probs.length ? esc(probs[0]) : tested ? `✓ Test sent ${testedAt}` : "Send yourself a test first"}</div>
      </div>`;
    $("#test").addEventListener("click", () => {
      testedKey = key(); testedAt = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      message(`Test sent to you by ${Object.keys(CH).filter((k) => c[k].on).map((k) => CH[k]).join(", ")}`); update();
    });
    $("#review").addEventListener("click", () => confirmSend(a, sms.segments, people));
  }

  function confirmSend(a, segments, people) {
    const later = s.when.mode === "later";
    const when = later ? new Date(s.when.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "Now";
    const root = $("#overlay-root");
    root.innerHTML = `<div class="ant-mask" data-close></div><div class="ant-modal" role="dialog" aria-label="Confirm send" style="width:min(480px,92vw)">
      <div class="ant-modal-title">${later ? "Schedule" : "Send"} to ${fmt(people)} people?</div>
      <div class="modal-sub">${esc(audienceSummary(f))}</div>
      <table class="confirm-table">
        ${Object.keys(CH).filter((k) => c[k].on).map((k) => `<tr><td>${CH[k]}</td><td class="n">${fmt(a[k])}</td>
          <td class="d">${k === "sms" ? `${segments} seg each · ≈ ${money(a.sms * segments * SEG_COST)}` : ""}</td></tr>`).join("")}
        <tr><td>When</td><td class="n" colspan="2">${esc(when)}</td></tr>
      </table>
      <div class="ant-modal-footer"><button class="ant-btn" data-close>Cancel</button>
        <button class="ant-btn ant-btn-primary" id="go">${later ? "Schedule" : "Send"} to ${fmt(people)} people</button></div></div>`;
    $$("[data-close]", root).forEach((b) => b.addEventListener("click", () => (root.innerHTML = "")));
    $("#go", root).addEventListener("click", () => {
      root.innerHTML = "";
      const saved = saveAs(s, later ? "scheduled" : "sending");
      if (later) saved.at = when.replace(" ET", "").replace(/(\w+ \d+), /, "$1, 2026, ");
      location.hash = "";
      if (!later) simulate(saved);
      message(later ? `Scheduled for ${when}` : "Sending started");
    });
  }

  update();
}

function chanCard(k, label, fieldsHtml, previewHtml) {
  return `<section class="ant-card chan-card" data-card="${k}"><div class="ant-card-head"><span class="head-left">
      <button class="ant-switch" role="switch" data-ch="${k}" aria-label="${label}"></button>${label}</span></div>
    <div class="ant-card-body"><div class="chan-body"><div class="chan-fields">${fieldsHtml}</div>
      <div><div class="preview-label">Preview</div>${previewHtml}</div></div></div></section>`;
}

function saveAs(s, status) {
  let target = s.id ? SENDS.find((x) => x.id === s.id) : null;
  if (!target) { target = { ...s, id: nextId++ }; SENDS.unshift(target); } else Object.assign(target, structuredClone(s));
  Object.assign(target, { status, by: ME, at: "Dec 7, 2026, 11:06 AM" });
  seedCounts(target, 0);
  return target;
}
