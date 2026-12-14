// ==UserScript==
// @name         GF Helper - Google Forms / Moodle <-> Claude
// @namespace    nikk.gf-helper
// @version      1.13
// @description  Збирає питання з тесту в запит для будь-якого AI і сам заповнює відповіді (ніколи не надсилає тест).
// @match        https://docs.google.com/forms/*
// @match        http://localhost/gf-helper-setup/*
// @match        *://*/*mod/quiz/attempt.php*
// @match        *://*/*mod/quiz/view.php*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/GrappurA/gf-moodle/main/gf-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/GrappurA/gf-moodle/main/gf-helper.user.js
// ==/UserScript==
//
// GENERATED FILE - edit src/ and run "npm run build".
// Never change @name or @namespace: Tampermonkey would install a second copy instead of updating.
// Updates: Tampermonkey checks @updateURL daily; publish with "npm run release" (docs/releasing.md).
// Without Tampermonkey: paste this whole file into the DevTools console (F12) on the form page.

(() => {
  // src/core/text.js
  var tidy = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  var norm = (s) => tidy(s).toLowerCase();
  var normTitle = (s) => norm(s).replace(/\s*\*$/, "");
  function toLetter(i) {
    let s = "";
    for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s;
    return s;
  }
  var fromLetter = (s) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  var asList = (v) => Array.isArray(v) ? v : [v];
  function plainText(v) {
    if (asList(v).some((x) => x !== null && typeof x === "object")) throw new Error("expected text, got several parts");
    return asList(v).join(", ");
  }
  var isBlank = (v) => v == null || v === "" || Array.isArray(v) && !v.length;

  // src/core/match.js
  function matchQuestion(dq, qs, used) {
    const byId = dq.id && qs.find((q) => q.id === dq.id);
    if (byId) return byId;
    const t = normTitle(dq.title);
    const free = qs.filter((q) => !used.has(q.n) && !(dq.id && q.id));
    const exact = free.find((q) => normTitle(q.title) === t);
    if (exact) return exact;
    const prefix = free.filter((q) => {
      const x = normTitle(q.title);
      return Math.min(t.length, x.length) >= 8 && (t.startsWith(x) || x.startsWith(t));
    });
    return prefix.length === 1 ? prefix[0] : void 0;
  }

  // src/core/question.js
  var blankQuestion = () => ({
    n: 0,
    id: null,
    title: "",
    desc: "",
    type: "",
    section: 1,
    notes: [],
    required: false,
    options: [],
    other: false,
    rows: [],
    cols: [],
    multi: false,
    scale: null,
    slots: [],
    // numbered blanks: [{label, options, multi}]
    manual: false
    // true = the user has to do it
  });

  // src/platforms/google-forms/data.js
  var TYPES = { 0: "short text", 1: "paragraph", 2: "single choice", 3: "dropdown", 4: "checkboxes", 5: "linear scale", 7: "grid", 9: "date", 10: "time", 13: "file upload", 18: "rating" };
  var named = (kind, title, tail) => `${kind}${title ? ` "${title}"` : ""} ${tail}`;
  function question(item) {
    const [id, title, desc, type2, data] = item;
    const d = Array.isArray(data) ? data : [];
    const q = { ...blankQuestion(), id: String(id), title: title || "", desc: desc || "", type: TYPES[type2] || "unknown type", manual: !TYPES[type2] };
    if (item[9]) q.hasImage = true;
    if (type2 === 7) {
      q.rows = d.map((r) => r?.[3]?.[0] ?? "");
      q.cols = (d[0]?.[1] || []).map((o) => String(o?.[0] ?? ""));
      q.multi = d[0]?.[11]?.[0] === 1;
      q.required = !!d[0]?.[2];
      return q;
    }
    const e = d[0] || [];
    q.required = !!e[2];
    for (const o of e[1] || []) {
      if (o?.[4]) q.other = true;
      else q.options.push(String(o?.[0] ?? ""));
      if (o?.[5]) q.optionImages = true;
    }
    if (type2 === 5 && Array.isArray(e[3])) q.scale = e[3];
    return q;
  }
  function questionsFromData(fb) {
    const items = fb?.[1]?.[1];
    if (!Array.isArray(items)) return null;
    const qs = [];
    let section = 1, notes = [];
    let picture = null;
    const flush = () => {
      if (qs.length && notes.length) {
        qs.at(-1).after = notes;
        notes = [];
      }
    };
    for (const it of items) {
      if (!Array.isArray(it)) continue;
      const [, title, desc, type2] = it;
      const text = [title, desc].filter(Boolean).join(" - ");
      if (type2 === 8) {
        flush();
        section++;
        picture = null;
        if (text) notes.push(`Section: ${text}`);
      } else if (type2 === 6) {
        if (text) notes.push(text);
      } else if (type2 === 11) {
        picture = String(it[0]);
        notes.push(named("IMAGE", title, "here - not visible to you"));
      } else if (type2 === 12) notes.push(named("VIDEO", text, "here"));
      else {
        qs.push({ ...question(it), n: qs.length + 1, section, notes, ...picture && { pictureItem: picture } });
        notes = [];
      }
    }
    flush();
    return qs.length ? qs : null;
  }
  var aboutFromData = (fb) => ({ title: fb?.[1]?.[8] || "", desc: fb?.[1]?.[0] || "" });
  function loadData() {
    try {
      if (Array.isArray(window.FB_PUBLIC_LOAD_DATA_)) return window.FB_PUBLIC_LOAD_DATA_;
    } catch {
    }
    for (const s of document.scripts) {
      const t = s.textContent || "";
      const i = t.indexOf("FB_PUBLIC_LOAD_DATA_");
      if (i < 0) continue;
      const a = t.indexOf("[", i), b = t.lastIndexOf("]");
      if (a < 0 || b < a) continue;
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
      }
    }
    return null;
  }

  // src/core/choices.js
  var indexes = (options, test) => options.map((o, i) => test(o) ? i : -1).filter((i) => i >= 0);
  function containsWords(whole, part) {
    if (part.length < 3) return false;
    const i = whole.indexOf(part);
    if (i < 0) return false;
    const word = /[\p{L}\p{N}]/u;
    return !word.test(whole[i - 1] || " ") && !word.test(whole[i + part.length] || " ");
  }
  var NEGATION = new RegExp("(?<![\\p{L}\\p{N}])(not|no|never|none|\\p{L}+n['’]t|не|ні|ніколи|нет|никогда)(?![\\p{L}\\p{N}])", "u");
  var namesAnother = (s, own, count) => [...s.matchAll(/(?:^|[\s,;/&+(])([A-Z]{1,2})(?=[).:]|$)/g)].some((m) => {
    const i = fromLetter(m[1]);
    return i < count && i !== own;
  });
  function byText(s, options) {
    const exact = options.findIndex((o) => tidy(o) === s);
    if (exact >= 0) return exact;
    const loose = indexes(options, (o) => norm(o) === norm(s));
    if (loose.length > 1) throw new Error(`answer "${s}" fits several options`);
    return loose.length ? loose[0] : -1;
  }
  function resolveChoice(ans, options) {
    const s = tidy(ans);
    if (!s) throw new Error("empty answer");
    const text = byText(s, options);
    const bare = s.match(/^\(?([A-Za-z]|[A-Z]{2})[).:]*$/);
    const letter = bare ? fromLetter(bare[1]) : -1;
    if (letter >= 0 && letter < options.length) {
      if (text >= 0 && text !== letter && tidy(options[text]) === s) throw new Error(`"${s}" is ambiguous (letter ${toLetter(letter)} or option "${options[text]}")`);
      return { value: options[letter] };
    }
    if (text >= 0) return { value: options[text] };
    if (/^other\s*:/i.test(s)) return { other: s.replace(/^other\s*:\s*/i, "") };
    const pre = s.match(/^\(?([A-Z]{1,2})(\)|\.|:|\s-|\s)\s*(.+)$/);
    if (pre) {
      const li = fromLetter(pre[1]), ti = byText(tidy(pre[3]), options);
      const inRange = li < options.length;
      if (ti >= 0 && inRange && ti !== li) throw new Error(`"${s}" is ambiguous (letter and text disagree)`);
      if (ti >= 0) return { value: options[ti] };
      if (pre[2] !== " " && inRange && namesAnother(pre[3], li, options.length)) throw new Error(`"${s}" names several options`);
      if (pre[2] !== " " && inRange) return { value: options[li] };
    }
    const n = norm(s);
    const part = indexes(options, (o) => containsWords(norm(o), n) && NEGATION.test(norm(o)) === NEGATION.test(n));
    if (part.length === 1) return { value: options[part[0]], loose: true };
    throw new Error(`answer "${s}" ${part.length ? "fits several options" : "matches no option"}`);
  }
  function findCandidate(cands, value, read4) {
    const v = tidy(value), n = norm(value);
    const tiers = [
      (c) => tidy(c.value) === v,
      (c) => tidy(c.label) === v,
      (c) => norm(c.value) === n || norm(c.label) === n,
      (c) => norm(c.label).startsWith(n + ",")
      // e.g. "LAN, response for row 1"
    ];
    const list = cands.map((el) => ({ el, ...read4(el) }));
    for (const tier of tiers) {
      const hits = list.filter(tier);
      if (!hits.length) continue;
      if (new Set(hits.map((h2) => tidy(h2.value))).size > 1) throw new Error(`several options look like "${value}"`);
      return hits[0].el;
    }
    return null;
  }

  // src/core/set-text.js
  function setText(el, v) {
    el.scrollIntoView({ block: "center" });
    el.focus();
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
  }

  // src/core/wait.js
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, ms = 1500, step = 25) {
    const t0 = Date.now();
    for (; ; ) {
      const v = fn();
      if (v) return v;
      if (Date.now() - t0 > ms) return null;
      await sleep(step);
    }
  }

  // src/platforms/google-forms/page.js
  var visible = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  var optVal = (el) => el.getAttribute("data-value") ?? el.getAttribute("data-answer-value") ?? el.getAttribute("aria-label") ?? el.textContent;
  var NOT_TEXT = ["hidden", "radio", "checkbox", "file", "date", "submit", "button"];
  var textInputs = (el) => [...el.querySelectorAll("input")].filter((i) => !NOT_TEXT.includes(i.type) && visible(i));
  var gridRows = (el) => [...el.querySelectorAll('[role="radiogroup"],[role="group"]')].filter((r) => r.querySelector('[role="radio"],[role="checkbox"]'));
  var OTHER = "__other_option__";
  function kindOf(el) {
    const groups = el.querySelectorAll('[role="radiogroup"],[role="group"]');
    if (groups.length > 1 || el.querySelector('[role="group"] [role="checkbox"]')) return "grid";
    if (el.querySelector('[role="radio"]')) return "radio";
    if (el.querySelector('[role="checkbox"]')) return "checkbox";
    if (el.querySelector('input[type="date"]')) return "date";
    const inputs = textInputs(el);
    if (inputs.length >= 2) return "multi";
    if (el.querySelector('[role="listbox"]')) return "dropdown";
    if (el.querySelector("textarea")) return "paragraph";
    if (inputs.length === 1) return "text";
    if (/add file|додати файл|добавить файл/i.test(el.textContent)) return "file";
    return null;
  }
  var idOf = (el) => (el.querySelector("[data-params]")?.getAttribute("data-params").match(/^%\.@\.\[(\d+)/) || [])[1] || null;
  function pageQuestions() {
    const out = [], seen = {};
    for (const el of document.querySelectorAll('[role="listitem"]')) {
      if (el.parentElement?.closest('[role="listitem"]')) continue;
      const head = el.querySelector('[role="heading"]');
      const kind = head && kindOf(el);
      if (!kind) continue;
      const title = head.textContent || "", id = idOf(el);
      const t = normTitle(title);
      seen[t] = (seen[t] || 0) + 1;
      out.push({ el, id, title, kind, key: id ? `id:${id}` : `t:${t}#${seen[t]}`, required: /\*\s*$/.test(title.trim()) });
    }
    return out;
  }
  function pageSig() {
    const hist = document.querySelector('input[name="pageHistory"]')?.value || "";
    return hist + "|" + pageQuestions().map((d) => d.key).join("|");
  }
  var optionEls = (dq) => [...dq.el.querySelectorAll(`[role="${{ radio: "radio", checkbox: "checkbox" }[dq.kind] || "option"}"]`)];
  function pageOptions(dq) {
    return [...new Set(optionEls(dq).map(optVal).filter((v) => v && v.trim() && v !== OTHER))];
  }
  var otherOption = (el, role) => el.querySelector(`[role="${role}"][data-value="${OTHER}"],[role="${role}"][data-answer-value="${OTHER}"]`);
  function valueState({ el, kind }) {
    const checked = (box2) => !!box2.querySelector('[aria-checked="true"]');
    const parts = {
      radio: () => [checked(el)],
      checkbox: () => [checked(el)],
      grid: () => gridRows(el).map(checked),
      dropdown: () => [[...el.querySelectorAll('[role="option"][aria-selected="true"]')].some((o) => o.getAttribute("data-value") !== "" && optVal(o)?.trim())],
      paragraph: () => [!!el.querySelector("textarea")?.value],
      file: () => [false]
    }[kind];
    const list = parts ? parts() : [...el.querySelectorAll('input[type="date"]'), ...textInputs(el)].map((i) => !!i.value);
    return list.length && list.every(Boolean) ? "full" : list.some(Boolean) ? "part" : "none";
  }
  function questionsFromPage() {
    const types = { radio: "single choice", checkbox: "checkboxes", dropdown: "dropdown", date: "date", paragraph: "paragraph", text: "short text", multi: "time", grid: "grid", file: "file upload" };
    return pageQuestions().map((dq, i) => {
      const q = { ...blankQuestion(), n: i + 1, id: dq.id, title: dq.title.replace(/\s*\*\s*$/, "").trim(), type: types[dq.kind], required: dq.required };
      if (["radio", "checkbox", "dropdown"].includes(dq.kind)) {
        q.options = pageOptions(dq);
        q.other = !!otherOption(dq.el, dq.kind);
      }
      if (dq.kind === "grid") {
        const rows = gridRows(dq.el);
        q.rows = rows.map((r) => r.getAttribute("aria-label") || "");
        q.cols = [...rows[0].querySelectorAll('[role="radio"],[role="checkbox"]')].map(optVal);
        q.multi = !!rows[0].querySelector('[role="checkbox"]');
      }
      return q;
    });
  }
  var hasBigImage = (dq) => [...dq.el.querySelectorAll("img")].some((im) => (im.naturalWidth || im.width) > 48);
  var WORDS = {
    next: ["next", "далі", "далее", "weiter", "suivant", "siguiente", "dalej"],
    submit: ["submit", "надіслати", "отправить", "senden", "envoyer", "enviar", "wyślij"]
  };
  var JSNAME = { next: "OCpkoe", submit: "M2UYVd" };
  function findButton(kind) {
    const b = document.querySelector(`[role="button"][jsname="${JSNAME[kind]}"]`);
    if (b && visible(b)) return b;
    return [...document.querySelectorAll('[role="button"],button')].find((x) => visible(x) && WORDS[kind].includes(normTitle(x.textContent))) || null;
  }
  var errorText = () => [...document.querySelectorAll('[role="alert"]')].filter(visible).map((a) => a.textContent.trim()).filter(Boolean).join("|");

  // src/platforms/google-forms/controls.js
  var read = (el) => ({ value: optVal(el), label: el.getAttribute("aria-label") });
  function findOption(els, value) {
    const el = findCandidate(els, value, read);
    if (!el) throw new Error(`option "${value}" not found on page`);
    return el;
  }
  function mouse(el) {
    for (const t of ["mousedown", "mouseup"]) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }));
  }
  async function toggleTo(el, want) {
    const done = () => el.getAttribute("aria-checked") === "true" === want;
    if (done()) return;
    el.scrollIntoView({ block: "center" });
    el.click();
    if (await waitFor(done, 250)) return;
    mouse(el);
    if (await waitFor(done, 250)) return;
    throw new Error("could not click option");
  }
  async function pickDropdown(box2, value) {
    const all = () => [...box2.querySelectorAll('[role="option"]')];
    const shown2 = () => all().filter((o) => o.getBoundingClientRect().height > 0);
    const real = (list) => list.filter((o) => o.getAttribute("data-value") !== "");
    const target = tidy(optVal(findOption(real(all()), value)));
    const isSet = () => all().some((o) => o.getAttribute("aria-selected") === "true" && tidy(optVal(o)) === target);
    const isOpen = () => shown2().length > 1;
    if (!isOpen() && isSet()) return;
    box2.scrollIntoView({ block: "center" });
    const arrow = () => {
      for (const t of ["keydown", "keyup"]) box2.dispatchEvent(new KeyboardEvent(t, { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true, cancelable: true }));
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      box2.focus();
      if (!isOpen()) {
        arrow();
        if (!await waitFor(isOpen, 700)) {
          mouse(box2);
          box2.click();
          await waitFor(isOpen, 700);
        }
      }
      const opt = real(shown2()).find((o) => tidy(optVal(o)) === target);
      if (!isOpen() || !opt) continue;
      mouse(opt);
      if (await waitFor(isSet, 1500)) {
        await sleep(150);
        return;
      }
    }
    throw new Error("dropdown did not accept the choice");
  }

  // src/platforms/google-forms/datetime.js
  function parseTime(s) {
    const m = String(s).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([ap])\.?m)?/i);
    if (!m) return null;
    let h2 = +m[1];
    if (m[4]) h2 = h2 % 12 + (/p/i.test(m[4]) ? 12 : 0);
    return { h: h2, m: m[2], s: m[3] };
  }
  var DAY = /day|день|дня|дата/;
  var MONTH = /month|місяц|месяц/;
  var YEAR = /year|рік|год$/;
  async function fillTime(el, inputs, t) {
    const box2 = el.querySelector('[role="listbox"]');
    const hour = box2 ? t.h % 12 || 12 : t.h;
    [String(hour).padStart(2, "0"), t.m, t.s].forEach((v, i) => {
      if (v != null && inputs[i]) setText(inputs[i], v);
    });
    if (!box2) return;
    const half = [...box2.querySelectorAll('[role="option"]')].map(optVal).filter((v) => v?.trim());
    const pm = t.h >= 12;
    const pick2 = half.find((v) => (pm ? /^(p\.?\s?m|пп)/i : /^(a\.?\s?m|дп)/i).test(v)) ?? half[pm ? 1 : 0];
    await pickDropdown(box2, pick2);
  }
  async function fillDateTime(el, ans) {
    const s = String(ans);
    const d = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    const t = parseTime(s);
    if (!d && !t) throw new Error(`can't read date/time "${s}"`);
    const dateBox = el.querySelector('input[type="date"]');
    const label = (i) => norm(i.getAttribute("aria-label"));
    const inputs = textInputs(el);
    const isDate = (i) => [DAY, MONTH, YEAR].some((r) => r.test(label(i)));
    const timeInputs = inputs.filter((i) => !isDate(i));
    if ((dateBox || inputs.some(isDate)) && !d) throw new Error(`expected a date, got "${s}"`);
    if (timeInputs.length && !t) throw new Error(`expected a time, got "${s}"`);
    if (d && dateBox) setText(dateBox, `${d[1]}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}`);
    else if (d) {
      for (const i of inputs) {
        if (DAY.test(label(i))) setText(i, d[3]);
        else if (MONTH.test(label(i))) setText(i, d[2]);
        else if (YEAR.test(label(i))) setText(i, d[1]);
      }
    }
    if (timeInputs.length) await fillTime(el, timeInputs, t);
  }

  // src/platforms/google-forms/fill.js
  var cells = (row) => [...row.querySelectorAll('[role="radio"],[role="checkbox"]')];
  async function fillOther(el, role, text) {
    const opt = otherOption(el, role);
    if (!opt) throw new Error('form has no "Other" option here');
    await toggleTo(opt, true);
    const box2 = textInputs(el)[0];
    if (!box2) throw new Error('no "Other" text box');
    setText(box2, text);
  }
  async function fillGrid(el, q, ans) {
    if (ans === null || typeof ans !== "object") throw new Error("expected one answer per row");
    const rows = gridRows(el);
    const cols = q.cols.length ? q.cols : cells(rows[0]).map(optVal);
    const labels = q.rows.length ? q.rows : rows.map((r) => r.getAttribute("aria-label") || "");
    const entries = Array.isArray(ans) ? ans.map((v, i) => [String(i + 1), v]) : Object.entries(ans);
    const rowAt = (i) => rows.find((r) => labels[i] && norm(r.getAttribute("aria-label")) === norm(labels[i])) || rows[i];
    const plan = /* @__PURE__ */ new Map();
    for (const [k, v] of entries) {
      const num2 = k.match(/^\s*(?:row\s*)?(\d+)\s*$/i);
      const idx = num2 ? +num2[1] - 1 : labels.findIndex((l) => norm(l) === norm(k));
      const row = rowAt(idx);
      if (!row) throw new Error(`grid row ${k} not found`);
      const els = cells(row);
      const radios = els[0]?.getAttribute("role") === "radio";
      if (radios && asList(v).length > 1) throw new Error(`several answers in grid row ${k}`);
      if (isBlank(v) && (radios || !Array.isArray(v))) continue;
      const wanted = new Set(asList(v).map((x) => findOption(els, resolveChoice(x, cols).value)));
      plan.set(row, wanted);
    }
    for (const [row, wanted] of plan) {
      for (const c of cells(row)) {
        if (c.getAttribute("role") === "checkbox") await toggleTo(c, wanted.has(c));
        else if (wanted.has(c)) await toggleTo(c, true);
      }
    }
    const missing = labels.map((_, i) => i).filter((i) => !plan.has(rowAt(i))).map((i) => i + 1);
    if (missing.length) throw new Error(`no answer for grid row ${missing.join(", ")}`);
  }
  async function fillCheckboxes(dq, ans, opts) {
    const picks = asList(ans).map((x) => resolveChoice(x, opts));
    const els = optionEls(dq);
    const otherEl = otherOption(dq.el, "checkbox");
    const other = picks.find((p) => p.other !== void 0);
    const wanted = new Set(picks.filter((p) => p.value !== void 0).map((p) => findOption(els, p.value)));
    for (const el of els) if (el !== otherEl || !other) await toggleTo(el, wanted.has(el));
    if (other) await fillOther(dq.el, "checkbox", other.other);
  }
  async function fillQuestion(dq, q, ans) {
    const { el, kind } = dq;
    if (q.type === "file upload" || kind === "file") throw new Error("file upload - do it manually");
    if (q.type === "grid" || kind === "grid") return fillGrid(el, q, ans);
    if (kind === "date" || kind === "multi") return fillDateTime(el, ans);
    const opts = q.options.length ? q.options : pageOptions(dq);
    if (kind === "checkbox") return fillCheckboxes(dq, ans, opts);
    if (kind === "radio" || kind === "dropdown") {
      const list = asList(ans);
      if (list.length > 1) throw new Error("several answers for a single-choice question");
      const r = resolveChoice(list[0], opts);
      if (r.other !== void 0) return fillOther(el, "radio", r.other);
      if (kind === "radio") return toggleTo(findOption(optionEls(dq), r.value), true);
      return pickDropdown(el.querySelector('[role="listbox"]'), r.value);
    }
    const val = plainText(ans);
    if (kind === "paragraph") return setText(el.querySelector("textarea"), val);
    if (kind === "text") return setText(textInputs(el)[0], val);
    throw new Error(`unsupported question (${kind})`);
  }

  // src/platforms/google-forms/pictures.js
  var big = (im) => (im.naturalWidth || im.width) > 48;
  function optionBox(el, all) {
    let box2 = el;
    while (box2.parentElement && all.filter((o) => box2.parentElement.contains(o)).length === 1) box2 = box2.parentElement;
    return box2;
  }
  function pictureAbove(el) {
    for (let x = el.previousElementSibling; x; x = x.previousElementSibling) {
      if (!x.matches('[role="listitem"]') && !x.querySelector('[role="listitem"]')) continue;
      if (x.querySelector('[role="heading"]') && kindOf(x)) continue;
      if (hasBigImage({ el: x })) return [...x.querySelectorAll("img")].find(big);
    }
    return null;
  }
  function pictures(dq, q) {
    const opts = optionEls(dq);
    const boxes = opts.map((o) => optionBox(o, opts));
    const options = [];
    opts.forEach((o, i) => {
      const img = [...boxes[i].querySelectorAll("img")].find(big);
      if (!img) return;
      const v = optVal(o) || "";
      const at2 = q?.options?.indexOf(v) ?? -1;
      const unique = at2 >= 0 && q.options.indexOf(v, at2 + 1) < 0;
      options.push({ letter: toLetter(unique ? at2 : i), img });
    });
    const own = [...dq.el.querySelectorAll("img")].filter((im) => big(im) && !boxes.some((b) => b.contains(im)));
    return { own, options, above: q?.pictureItem ? pictureAbove(dq.el) : null };
  }

  // src/platforms/google-forms/index.js
  function extract() {
    const fb = loadData();
    const fromData = fb && questionsFromData(fb);
    const qs = fromData || questionsFromPage();
    const used = /* @__PURE__ */ new Set();
    for (const dq of pageQuestions()) {
      const q = matchQuestion(dq, qs, used);
      if (!q) continue;
      used.add(q.n);
      if (!q.optionImages && hasBigImage(dq)) q.hasImage = true;
    }
    return { qs, about: aboutFromData(fb), allPages: !!fromData };
  }
  var googleForms = {
    id: "google-forms",
    name: "Google Forms",
    detect: () => location.hostname === "docs.google.com" && /^\/forms\/.*\/(viewform|formResponse)$/.test(location.pathname),
    formKey: () => (location.pathname.match(/\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?([^/]+)/) || [])[1] || location.pathname,
    extract,
    pageQuestions,
    pageSig,
    pageNumber: () => document.querySelector('input[name="pageHistory"]')?.value.split(",").length || 1,
    valueState,
    fill: fillQuestion,
    pictures,
    // (dq, q) -> {own: [img], options: [{letter, img}], above: img|null}
    ready: () => !!(pageQuestions().length || findButton("next") || findButton("submit")),
    errorText,
    submitButton: () => findButton("submit"),
    nextButton() {
      const b = findButton("next");
      return b && b !== findButton("submit") ? b : null;
    }
  };

  // src/platforms/moodle/blanks.js
  function resolveBlanks(ans, blanks, read4, { optional = false } = {}) {
    const object = ans !== null && typeof ans === "object";
    if (!object && blanks.length > 1) throw new Error("expected one answer per blank");
    const given = !object || blanks.length === 1 && Array.isArray(ans) ? { 1: ans } : Array.isArray(ans) ? Object.fromEntries(ans.map((v, i) => [i + 1, v])) : ans;
    const wanted = /* @__PURE__ */ new Map(), errors = [];
    for (const [key, v] of Object.entries(given)) {
      const b = blanks[+(key.match(/\d+/) || [0])[0] - 1];
      if (!b) {
        errors.push(`there is no blank ${key}`);
        continue;
      }
      if (isBlank(v)) continue;
      try {
        wanted.set(b, read4(b, v));
      } catch (e) {
        errors.push(`blank ${key}: ${e.message}`);
      }
    }
    if (!optional) blanks.forEach((b, i) => {
      if (!wanted.has(b) && !errors.some((e) => e.startsWith(`blank ${i + 1}:`))) errors.push(`no answer for blank ${i + 1}`);
    });
    return { wanted, errors };
  }

  // src/platforms/moodle/text.js
  var DROP = "script,style,input,select,textarea,button,.answernumber,.accesshide,.visually-hidden";
  var MATHS = ".MathJax_Preview,.MathJax,.MathJax_Display,.MathJax_SVG,.MathJax_SVG_Display,.MathJax_CHTML,.MJXc-display,.MJX_Assistive_MathML";
  var BLOCK = "p,div,li,tr,pre,h1,h2,h3,h4,h5";
  function textOf(el) {
    if (!el) return "";
    const c = el.cloneNode(true);
    const formulas = [...c.querySelectorAll('script[type^="math/tex"]')];
    if (formulas.length) c.querySelectorAll(MATHS).forEach((x) => x.remove());
    for (const x of formulas) x.replaceWith(/display/.test(x.type) ? `\\[${x.textContent}\\]` : `\\(${x.textContent}\\)`);
    c.querySelectorAll('input[type="text"]').forEach((x) => x.replaceWith("____"));
    c.querySelectorAll(DROP).forEach((x) => x.remove());
    c.querySelectorAll("sup").forEach((x) => x.prepend("^"));
    c.querySelectorAll("td,th").forEach((x) => x.append(" "));
    c.querySelectorAll("br").forEach((x) => x.replaceWith("\u2028"));
    const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode;
      if (t.data !== "\u2028" && !t.parentElement.closest("pre")) t.data = t.data.replace(/[\s\u00a0]+/g, " ");
    }
    c.querySelectorAll(BLOCK).forEach((x) => x.append("\n"));
    return c.textContent.replace(/[\u00ad\u200b-\u200d\ufeff]/g, "").replace(/\u00a0/g, " ").replace(/\u2028/g, "\n").replace(/ +\n/g, "\n").replace(/\n{2,}/g, "\n").trim();
  }

  // src/platforms/moodle/slots.js
  var CONTROLS = 'select,textarea,input[type="text"],input[type="number"],input:not([type]),input[type="radio"],input[type="checkbox"],.drop[class*="place"]';
  var classNumber = (el, prefix) => +([...el.classList].map((c) => c.match(`^${prefix}(\\d+)$`)).find(Boolean) || [])[1] || null;
  var isAnswer = (el) => !el.closest(".im-controls,.questionflag,.accesshide") && !/_-/.test(el.name || "") && !(el.type === "radio" && el.value === "-1");
  var groupName = (el) => el.type === "checkbox" ? "c:" + el.name.replace(/choice\d+$|\d+$/, "") : "r:" + el.name;
  var byFor = (root, id) => id && root.querySelector(`label[for="${CSS.escape(id)}"]`);
  function optionText(root, el, i) {
    const named3 = el.getAttribute("aria-labelledby");
    const box2 = named3 && root.querySelector(`[id="${CSS.escape(named3)}"]`) || byFor(root, el.id) || el.closest("label") || el.parentElement;
    return tidy(textOf(box2)) || `[image ${i + 1}]`;
  }
  var isPlaceholder = (o, i) => i === 0 && (o.value === "" || o.value === "0" && !!o.closest(".que.match,.que.randomsamatch"));
  var menuOptions = (el) => [...el.options].filter((o, i) => !isPlaceholder(o, i)).map((o) => ({ el: o, text: tidy(o.textContent) || `[option ${o.value}]` }));
  function dragOptions(root, group) {
    const found = /* @__PURE__ */ new Map();
    for (const d of root.querySelectorAll(`.draghome.group${group}`)) {
      const no = classNumber(d, "choice");
      if (no && !found.has(no)) found.set(no, { choice: no, text: tidy(d.tagName === "IMG" ? d.alt : textOf(d)) || `[image ${no}]`, image: d.tagName === "IMG" });
    }
    return [...found.values()].sort((a, b) => a.choice - b.choice);
  }
  function place(root, input, drop) {
    const group = classNumber(input, "group");
    return { kind: "place", input, drop, group, place: classNumber(input, "place"), options: dragOptions(root, group) };
  }
  function findSlots(root) {
    if (root.matches(".ddimageortext")) {
      return [...root.querySelectorAll("input.placeinput")].map((i) => ({ ...place(root, i, null), label: "" }));
    }
    const body2 = root.querySelector(".formulation") || root;
    const slots = [], groups = {};
    for (const el of body2.querySelectorAll(CONTROLS)) {
      if (!isAnswer(el)) continue;
      const label = tidy(textOf(el.closest("tr")?.querySelector("td.text")));
      if (el.matches(".drop")) {
        const input = root.querySelector(`input.placeinput.place${classNumber(el, "place")}`);
        if (input) slots.push({ ...place(root, input, el), el, label: "" });
      } else if (el.tagName === "SELECT") slots.push({ kind: "select", el, label, options: menuOptions(el) });
      else if (el.type === "radio" || el.type === "checkbox") {
        const key = groupName(el);
        if (!groups[key]) slots.push(groups[key] = { kind: el.type, el, label, options: [] });
        groups[key].options.push({ el, text: optionText(root, el, groups[key].options.length) });
      } else slots.push({ kind: el.tagName === "TEXTAREA" ? "long" : "text", el, label, options: [] });
    }
    return slots;
  }
  function slotFilled(s) {
    if (s.kind === "select") {
      const i = s.el.selectedIndex;
      return i >= 0 && !isPlaceholder(s.el.options[i], i);
    }
    if (s.kind === "radio" || s.kind === "checkbox") return s.options.some((o) => o.el.checked);
    if (s.kind === "place") return !!s.input.value && s.input.value !== "0";
    return !!s.el.value;
  }
  function numberSlots(copy) {
    copy.querySelectorAll(".im-controls").forEach((x) => x.remove());
    findSlots(copy).forEach((s, i) => {
      if (!s.el) return;
      const mark = ` [${i + 1}] `;
      if (s.kind !== "radio" && s.kind !== "checkbox") return s.el.replaceWith(mark);
      const box2 = s.el.closest(".answer,fieldset,.unitchoices");
      if (box2 && s.options.every((o) => box2.contains(o.el))) return box2.replaceWith(mark);
      s.options.forEach((o, n) => {
        byFor(copy, o.el.id)?.remove();
        const own = o.el.closest("label") || o.el;
        if (n) own.remove();
        else own.replaceWith(mark);
      });
    });
  }

  // src/platforms/moodle/special.js
  var orderItems = (el) => [...el.querySelectorAll(".sortablelist li.sortableitem, ul.sortablelist > li")].map((li, i) => ({ el: li, id: li.id, image: !!li.querySelector("img:not(.icon)"), text: tidy(textOf(li.querySelector("[data-itemcontent]") || li)) || `[image ${i + 1}]` })).sort((a, b) => a.id < b.id ? -1 : 1);
  var orderInput = (el) => [...el.querySelectorAll('input[type="hidden"]')].find((i) => /^ordering_item_/.test(i.value));
  function markers(el) {
    return [...el.querySelectorAll("input.choices")].map((input) => {
      const choice = classNumber(input, "choice");
      const m = el.querySelector(`.marker.choice${choice} .markertext`);
      return { choice, input, text: tidy(textOf(m)), max: input.classList.contains("infinite") ? Infinity : classNumber(input, "noofdrags") || 1 };
    });
  }
  function placeInfo(el) {
    try {
      const live = el.querySelector(".dropzones")?.dataset.placeInfo;
      if (live) return JSON.parse(live);
      const doc = el.ownerDocument;
      for (const s of doc.scripts) {
        const at2 = s.textContent.indexOf(`"${el.id}"`);
        if (at2 < 0 || !/ddimageortext/.test(s.textContent)) continue;
        const rest = s.textContent.slice(at2);
        const json = rest.match(/^"[^"]+",\s*(?:true|false),\s*(\{[\s\S]*?\}\}|\[[\s\S]*?\}\])\)/);
        if (json) return JSON.parse(json[1]);
      }
    } catch {
    }
    return {};
  }
  function placeLabels(el) {
    const info = Object.values(placeInfo(el));
    const image = el.querySelector("img.dropbackground");
    const size = image?.naturalWidth ? ` of a ${image.naturalWidth}x${image.naturalHeight} picture` : " of the picture";
    return findSlots(el).map((s) => {
      const p = info.find((x) => +x.no === s.place);
      return p?.xy ? `target at x=${p.xy[0]}, y=${p.xy[1]} (its top left corner, in pixels${size})${p.text ? ` "${p.text}"` : ""}` : `target ${s.place}`;
    });
  }
  var essayBox = (el) => [...el.querySelectorAll(".formulation textarea")].find((t) => !/_-/.test(t.name)) || null;
  var richEditor = (box2) => window.tinymce?.get?.(box2.id) || null;
  var essayText = (box2) => (richEditor(box2)?.getContent({ format: "text" }) ?? box2.value).trim();

  // src/platforms/moodle/drag.js
  var at = (x, y) => ({ bubbles: true, cancelable: true, view: window, button: 0, buttons: 1, clientX: x, clientY: y });
  var mouse2 = (el, type2, x, y) => el.dispatchEvent(new MouseEvent(type2, at(x, y)));
  var escape = (el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true }));
  var middle = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  function drag(el, from, to) {
    const [x1, y1] = from(), [x2, y2] = to();
    mouse2(el, "mousedown", x1, y1);
    mouse2(document.body, "mousemove", x2, y2);
    mouse2(document.body, "mouseup", x2, y2);
  }
  var still = (que) => waitFor(() => !que.querySelector(".beingdragged"), 1500);
  async function toPlace(que, slot, choice) {
    const drop = slot.drop || await waitFor(() => que.querySelector(`.dropzone.place${slot.place}`), 4e3);
    const done = () => +slot.input.value === choice;
    if (done()) return;
    const home = () => que.querySelector(`.draghome.group${slot.group}.choice${choice}.unplaced:not(.dragplaceholder)`);
    for (let i = 0; drop && i < 2 && !done(); i++) {
      const el = await waitFor(home, 800);
      if (!el) break;
      drop.scrollIntoView({ block: "center" });
      drag(el, () => middle(el.getBoundingClientRect()), () => middle(drop.getBoundingClientRect()));
      await waitFor(done, 800);
      await still(que);
    }
    if (!done()) slot.input.value = choice;
  }
  async function fillPlaces(que, wanted) {
    await waitFor(() => que.querySelector(".unplaced,.placed"), 4e3);
    for (const [slot, choice] of wanted) {
      if (!+slot.input.value || +slot.input.value === choice) continue;
      const drop = slot.drop || que.querySelector(`.dropzone.place${slot.place}`);
      if (drop) escape(drop);
      await waitFor(() => !+slot.input.value, 600);
      await still(que);
      await sleep(250);
    }
    for (const [slot, choice] of wanted) await toPlace(que, slot, choice);
  }
  async function fillMarkers(que, ans) {
    const list = markers(que);
    const { wanted, errors } = resolveBlanks(ans, list, (m, v) => {
      const points = Array.isArray(v?.[0]) ? v : [v];
      for (const p of points) if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => Number.isFinite(+n) && +n >= 0 && +n <= 100)) throw new Error(`"${JSON.stringify(v)}" is not a place on the picture`);
      if (points.length > m.max) throw new Error(`${points.length} places, but only ${m.max} marker(s)`);
      return points.map((p) => p.map(Number));
    }, { optional: true });
    const img = que.querySelector("img.dropbackground");
    await waitFor(() => img.naturalWidth && que.querySelector(".draghomes .marker.unneeded,.droparea .marker"), 6e3);
    if (!img.naturalWidth) throw new Error("the picture did not load");
    img.scrollIntoView({ block: "center" });
    for (const m of list) {
      if (!wanted.has(m)) continue;
      for (const el of que.querySelectorAll(`.droparea .marker.choice${m.choice}`)) escape(el);
      for (const [px, py] of wanted.get(m)) {
        const el = await waitFor(() => que.querySelector(`.draghomes .marker.choice${m.choice}.unneeded:not(.dragplaceholder)`), 800);
        if (!el) break;
        const r = el.getBoundingClientRect(), box2 = img.getBoundingClientRect();
        const from = [r.left + 2, r.top + 2];
        const dx = box2.left + Math.min(box2.width - 2, Math.max(2, box2.width * px / 100)) - r.left;
        const dy = box2.top + Math.min(box2.height - 2, Math.max(2, box2.height * py / 100)) - r.top;
        drag(el, () => from, () => [from[0] + dx, from[1] + dy]);
        await still(que);
      }
      const count = m.input.value.split(";").filter(Boolean).length;
      if (count !== wanted.get(m).length) m.input.value = wanted.get(m).map(([px, py]) => `${Math.round(px / 100 * img.naturalWidth)},${Math.round(py / 100 * img.naturalHeight)}`).join(";");
    }
    if (errors.length) throw new Error(errors.join("; "));
  }

  // src/platforms/moodle/page.js
  var isInfo = (el) => el.classList.contains("description");
  var body = (el) => el.querySelector(".formulation") || el;
  var choices = (el, type2) => [...body(el).querySelectorAll(`.answer input[type="${type2}"]`)].filter((i) => i.value !== "-1");
  var textBox = (el) => body(el).querySelector('input[type="text"]');
  function kindOf2(el) {
    const is = (c) => el.classList.contains(c);
    if (is("multichoice") || is("truefalse") || is("calculatedmulti")) {
      if (choices(el, "radio").length) return "radio";
      if (choices(el, "checkbox").length) return "checkbox";
    }
    if (is("essay")) return essayBox(el) ? "essay" : "manual";
    if (is("ordering")) return orderItems(el).length ? "order" : "manual";
    if (is("ddmarker")) return markers(el).length ? "points" : "manual";
    const slots = findSlots(el);
    if (slots.length === 1 && slots[0].kind === "text") return "text";
    return slots.length ? "blanks" : "manual";
  }
  function optionsOf(dq) {
    return choices(dq.el, dq.kind).map((el, i) => {
      const row = el.closest(".r0,.r1") || el.parentElement;
      const image = !!row.querySelector("img");
      return { el, image, text: tidy(textOf(row)) || `[image ${i + 1}]` };
    });
  }
  function titleOf(el, kind) {
    const fallback = el.querySelector(".no")?.textContent || "";
    if (kind === "blanks") {
      const copy = el.cloneNode(true);
      numberSlots(copy);
      return textOf(copy.querySelector(".qtext") || body(copy)) || fallback;
    }
    if (kind === "order") {
      const copy = el.cloneNode(true);
      copy.querySelectorAll(".ablock").forEach((x) => x.remove());
      return textOf(copy.querySelector(".qtext")) || fallback;
    }
    return textOf(el.querySelector(".qtext") || (kind === "text" ? body(el) : null)) || fallback;
  }
  function pageQuestions2(root = document) {
    return [...root.querySelectorAll('#responseform .que[id^="question-"]')].filter((el) => !isInfo(el)).map((el) => {
      const kind = kindOf2(el);
      return { el, id: el.id, key: "id:" + el.id, title: titleOf(el, kind), kind, required: false };
    });
  }
  function valueState2(dq) {
    const { el, kind } = dq;
    if (kind === "blanks") {
      const filled = findSlots(el).map(slotFilled);
      return filled.every(Boolean) ? "full" : filled.some(Boolean) ? "part" : "none";
    }
    const full = {
      radio: () => optionsOf(dq).some((o) => o.el.checked),
      checkbox: () => optionsOf(dq).some((o) => o.el.checked),
      text: () => !!textBox(el).value,
      essay: () => !!essayText(essayBox(el)),
      order: () => !!el.dataset.gfhSorted,
      // there's always some order, so only ours counts
      points: () => markers(el).some((m) => m.input.value)
    }[kind];
    return full?.() ? "full" : "none";
  }
  var TYPES2 = { radio: "single choice", checkbox: "checkboxes", text: "short text", essay: "paragraph", order: "ordering", points: "points on picture", blanks: "blanks" };
  var typeName = (dq) => {
    if (dq.kind === "manual") return `${dq.el.classList[1] || "unknown"} question`;
    return dq.kind === "text" && dq.el.matches(".numerical,.calculated,.calculatedsimple") ? "short text, a number" : TYPES2[dq.kind];
  };
  function slotsForPrompt(dq) {
    const labels = dq.el.matches(".ddimageortext") ? placeLabels(dq.el) : [];
    return findSlots(dq.el).map((s, i) => ({ label: labels[i] || s.label, options: s.options.map((o) => o.text), multi: s.kind === "checkbox" }));
  }
  function read2(dq) {
    const q = { ...blankQuestion(), n: +dq.el.querySelector(".qno")?.textContent, id: dq.id, title: dq.title, type: typeName(dq) };
    if (dq.kind === "manual") q.manual = true;
    if (dq.el.querySelector(".qtext img, img.dropbackground, td.text img") || dq.kind === "blanks" && body(dq.el).querySelector("img:not(.icon):not(.draghome)")) q.hasImage = true;
    if (dq.kind === "radio" || dq.kind === "checkbox" || dq.kind === "order") {
      const opts = dq.kind === "order" ? orderItems(dq.el) : optionsOf(dq);
      q.options = opts.map((o) => o.text);
      if (opts.some((o) => o.image)) q.optionImages = true;
    }
    if (dq.kind === "blanks") {
      q.slots = slotsForPrompt(dq);
      if (dq.el.querySelector("img.draghome")) q.optionImages = true;
    }
    if (dq.kind === "points") q.slots = markers(dq.el).map((m) => ({ label: m.text + (m.max > 1 ? " (may be used several times)" : ""), options: [] }));
    return q;
  }
  function readPage(root) {
    let notes = [];
    const notesFor = {};
    for (const el of root.querySelectorAll("#responseform .que")) {
      if (isInfo(el)) notes.push(textOf(el.querySelector(".qtext")));
      else {
        notesFor[el.id] = notes;
        notes = [];
      }
    }
    const qs = pageQuestions2(root).map((dq) => ({ ...read2(dq), notes: notesFor[dq.id] }));
    if (qs.length && notes.length) qs.at(-1).after = notes;
    return qs;
  }
  function questionsFrom(roots) {
    const qs = roots.flatMap(readPage);
    const own = qs.every((q) => Number.isInteger(q.n) && q.n > 0) && new Set(qs.map((q) => q.n)).size === qs.length;
    if (!own) qs.forEach((q, i) => {
      q.n = i + 1;
    });
    return qs;
  }

  // src/platforms/moodle/fill.js
  function pick(ans, opts, names) {
    const texts = names?.length === opts.length ? names : opts.map((o) => o.text);
    const r = resolveChoice(ans, texts);
    if (r.other !== void 0) throw new Error('this question has no "Other" option');
    const hits = opts.filter((o, i) => texts[i] === r.value);
    if (hits.length > 1) throw new Error(`several options are identical ("${r.value}")`);
    return hits[0];
  }
  function pickOne(ans, opts, names) {
    const list = asList(ans);
    if (list.length > 1) throw new Error("several answers for a single-choice question");
    return pick(list[0], opts, names);
  }
  function setChecked(el, want) {
    if (el.checked === want) return;
    if (el.disabled) throw new Error("this question is locked");
    el.click();
    if (el.checked !== want) throw new Error("could not click option");
  }
  function setBoxes(opts, chosen) {
    const wanted = new Set(chosen);
    for (const o of opts) setChecked(o.el, wanted.has(o));
  }
  function type(box2, text) {
    if (box2.disabled || box2.readOnly) throw new Error("this question is locked");
    setText(box2, text);
  }
  function setMenu(el, option) {
    if (el.disabled) throw new Error("this question is locked");
    el.value = option.value;
    for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
  }
  async function fillBlanks(que, q, ans) {
    const slots = findSlots(que);
    const names = (s) => q.slots?.[slots.indexOf(s)]?.options;
    const { wanted, errors } = resolveBlanks(ans, slots, (s, v) => {
      if (s.kind === "checkbox") return asList(v).map((x) => pick(x, s.options, names(s)));
      return s.options.length ? pickOne(v, s.options, names(s)) : plainText(v);
    });
    const places = /* @__PURE__ */ new Map();
    for (const [s, v] of wanted) {
      if (s.kind === "select") setMenu(s.el, v.el);
      else if (s.kind === "radio") setChecked(v.el, true);
      else if (s.kind === "checkbox") setBoxes(s.options, v);
      else if (s.kind === "place") places.set(s, v.choice);
      else type(s.el, v);
    }
    if (places.size) await fillPlaces(que, places);
    if (errors.length) throw new Error(errors.join("; "));
  }
  function fillOrder(que, q, ans) {
    const items = orderItems(que), input = orderInput(que);
    if (!input) throw new Error("could not find the list to sort");
    const order = asList(ans).map((a) => pick(a, items, q.options));
    if (order.length !== items.length || new Set(order).size !== items.length) throw new Error(`expected all ${items.length} items, each once`);
    const list = items[0].el.parentElement;
    order.forEach((o) => list.append(o.el));
    input.value = order.map((o) => o.id).join(",");
    que.dataset.gfhSorted = "1";
  }
  async function fillEssay(que, ans) {
    const box2 = essayBox(que), text = plainText(ans);
    if (box2.dataset.fieldtype === "editor" || que.querySelector(".qtype_essay_editor,.qtype_essay_editorfilepicker")) await waitFor(() => richEditor(box2)?.initialized, 3e3);
    const rich = richEditor(box2);
    const atto = que.querySelector(".editor_atto_content");
    if (!rich && !atto) return type(box2, text);
    const html = text.split("\n").map((l) => `<p>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;") || "<br>"}</p>`).join("");
    if (rich) {
      rich.setContent(html);
      rich.fire?.("change");
      rich.save();
    } else {
      atto.innerHTML = html;
    }
    box2.value = html;
    for (const t of ["input", "change"]) box2.dispatchEvent(new Event(t, { bubbles: true }));
  }
  async function fillQuestion2(dq, q, ans) {
    const { el, kind } = dq;
    if (kind === "manual") throw new Error("this question type is not supported - do it yourself");
    if (kind === "text") return type(textBox(el), plainText(ans));
    if (kind === "essay") return fillEssay(el, ans);
    if (kind === "order") return fillOrder(el, q, ans);
    if (kind === "points") return fillMarkers(el, ans);
    if (kind === "blanks") return fillBlanks(el, q, ans);
    const opts = optionsOf(dq);
    if (kind === "radio") return setChecked(pickOne(ans, opts, q.options).el, true);
    setBoxes(opts, asList(ans).map((a) => pick(a, opts, q.options)));
  }

  // src/platforms/moodle/pictures.js
  var OWN = ".qtext img:not(.icon), img.dropbackground, td.text img:not(.icon)";
  var inOption = (im) => im.closest(".answer, .sortablelist, .draghomes, .draghome");
  function pictures2(dq) {
    const el = dq.el, options = [];
    const add = (letter, box2) => {
      const img = box2?.matches?.("img") ? box2 : box2?.querySelector("img:not(.icon)");
      if (img) options.push({ letter, img });
    };
    if (dq.kind === "radio" || dq.kind === "checkbox") optionsOf(dq).forEach((o, i) => o.image && add(toLetter(i), o.el.closest(".r0,.r1") || o.el.parentElement));
    if (dq.kind === "order") orderItems(el).forEach((o, i) => o.image && add(toLetter(i), o.el));
    if (dq.kind === "blanks") {
      const nos = (g) => [...new Set([...el.querySelectorAll(`.draghome.group${g}`)].map((d) => classNumber(d, "choice")).filter(Boolean))].sort((a, b) => a - b);
      const seen = /* @__PURE__ */ new Set();
      for (const d of el.querySelectorAll("img.draghome")) {
        const g = classNumber(d, "group"), no = classNumber(d, "choice");
        if (no && !seen.has(g + ":" + no)) {
          seen.add(g + ":" + no);
          add(toLetter(nos(g).indexOf(no)), d);
        }
      }
    }
    const body2 = el.querySelector(".formulation") || el;
    const own = [...el.querySelectorAll(OWN), ...dq.kind === "blanks" ? body2.querySelectorAll("img:not(.icon):not(.draghome)") : []].filter((im, i, a) => a.indexOf(im) === i && (im.matches(".dropbackground") || !inOption(im)));
    return { own, options, above: null };
  }

  // src/platforms/moodle/pages.js
  var hidden = (name, root = document) => root.querySelector(`#responseform input[name="${name}"]`)?.value;
  var num = (v) => /^\d+$/.test(v ?? "") ? +v : null;
  var attemptId = () => hidden("attempt") || new URLSearchParams(location.search).get("attempt");
  var currentPage = () => num(hidden("thispage")) ?? 0;
  function nextButton() {
    const here = num(hidden("thispage")), next = num(hidden("nextpage"));
    return here !== null && next !== null && next > here ? document.querySelector("#mod_quiz-next-nav") : null;
  }
  var isOnlyPage = () => hidden("thispage") === "0" && hidden("nextpage") === "-1";
  function freePages() {
    const links = [...document.querySelectorAll(".qnbutton")];
    if (!links.length || !links.every((a) => a.classList.contains("free") && !a.classList.contains("blocked"))) return null;
    const pages = [...new Set(links.map((a) => num(a.dataset.quizPage)))].sort((a, b) => a - b);
    return pages.includes(null) || !pages.includes(currentPage()) ? null : pages;
  }
  async function fetchPage(n) {
    const url = new URL(location.href);
    url.searchParams.set("page", n);
    url.hash = "";
    const res = await fetch(url, { credentials: "same-origin", signal: AbortSignal.timeout(2e4) });
    if (!res.ok) throw new Error(`page ${n + 1}: error ${res.status}`);
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (hidden("attempt", doc) !== attemptId() || num(hidden("thispage", doc)) !== n) throw new Error(`page ${n + 1}: Moodle sent something else`);
    return doc;
  }

  // src/platforms/moodle/index.js
  var shown = (el) => el.offsetWidth || el.offsetHeight;
  async function thisPage(log) {
    if (!document.querySelector("#responseform mjx-container")) return document;
    try {
      return await fetchPage(currentPage());
    } catch (e) {
      log("! Formulas may be garbled - " + e.message);
      return document;
    }
  }
  async function extract2(log) {
    const about = { title: document.title, desc: "" };
    const pages = isOnlyPage() ? null : freePages();
    if (pages) {
      try {
        const docs = [];
        for (const n of pages) docs.push(n === currentPage() ? await thisPage(log) : await fetchPage(n));
        return { qs: questionsFrom(docs), about, allPages: true };
      } catch (e) {
        log("! Could not read the other pages - " + e.message);
      }
    }
    return { qs: questionsFrom([await thisPage(log)]), about, allPages: isOnlyPage() };
  }
  var moodle = {
    id: "moodle",
    name: "Moodle",
    detect: () => document.body.id === "page-mod-quiz-attempt" && !!document.querySelector("#responseform"),
    formKey: () => `${location.host}:${attemptId()}`,
    extract: extract2,
    pageQuestions: () => pageQuestions2(),
    pageSig: () => `${currentPage()}|${pageQuestions2().map((d) => d.id).join("|")}`,
    pageNumber: () => currentPage() + 1,
    valueState: valueState2,
    fill: fillQuestion2,
    pictures: pictures2,
    // (dq, q) -> {own: [img], options: [{letter, img}], above: img|null}
    ready: () => !!document.querySelector("#mod_quiz-next-nav") || pageQuestions2().length > 0,
    errorText: () => [...document.querySelectorAll("#connection-error")].filter(shown).map((e) => e.textContent.trim()).join("|"),
    nextButton,
    submitButton: () => document.querySelector("#mod_quiz-next-nav")
  };

  // src/platforms/index.js
  var PLATFORMS = [googleForms, moodle];
  var detectPlatform = () => PLATFORMS.find((p) => p.detect()) || null;

  // src/core/store.js
  var KEY = "gfh_state_v2";
  function createStore(formKey) {
    const get = () => {
      try {
        const s = JSON.parse(sessionStorage.getItem(KEY)) || {};
        return s.form === formKey ? s : {};
      } catch {
        return {};
      }
    };
    const set = (patch) => {
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ ...get(), ...patch, form: formKey }));
      } catch {
      }
    };
    return { get, set };
  }

  // src/core/personal.js
  var words = (s) => new Set(s.split(" "));
  var ABOUT = words("name surname firstname lastname fullname group email mail phone ім'я імя прізвище піб група пошта телефон имя фамилия фио группа почта");
  var EXTRA = words("your my full first last second student student's students enter please and or the of address number ваше ваша ваші ваш твоє повне студента введіть вкажіть та і й або електронна адреса електронної пошти по батькові номер групи телефону полное введите укажите и или электронная электронной почты адрес отчество группы");
  var canFill = (q) => !q.manual && q.type !== "file upload" && !isPersonal(q.title);
  function isPersonal(title) {
    const list = norm(title).replace(/[’ʼ`‘]/g, "'").replace(/e-mail/g, "email").replace(/[^\p{L}\p{N}']+/gu, " ").trim().split(" ");
    return list.some((w) => ABOUT.has(w)) && list.every((w) => ABOUT.has(w) || EXTRA.has(w));
  }

  // src/core/pictures.js
  var needsPicture = (q) => canFill(q) && !!(q.hasImage || q.optionImages || q.pictureItem);
  var waitingFor = (qs, answers = {}, skipped = {}) => qs.filter((q) => needsPicture(q) && isBlank(answers?.[q.n]) && !skipped[q.n]);
  var mergeAnswers = (stored, added) => ({ ...stored || {}, ...added });
  var ids = (qs) => qs.map((q) => "Q" + q.n).join(", ");

  // src/core/report.js
  function summarize(qs, results) {
    const L = [];
    const pick2 = (s) => qs.filter((q) => results[q.n]?.s === s);
    const ids2 = (list) => list.map((q) => "Q" + q.n).join(", ");
    for (const q of pick2("fail")) L.push(`x Q${q.n}: ${results[q.n].m}`);
    for (const r of Object.values(results)) if (r.title) L.push(`! "${r.title}": not in the extracted list, left empty`);
    if (pick2("skipped").length) L.push(`! Picture skipped, left empty: ${ids2(pick2("skipped"))}`);
    if (pick2("empty").length) L.push(`! Left empty: ${ids2(pick2("empty"))}`);
    if (pick2("kept").length) L.push(`Kept your own answer: ${ids2(pick2("kept"))}`);
    const unseen = qs.filter((q) => !results[q.n]);
    if (unseen.length) L.push(`Not shown by the form: ${ids2(unseen)}`);
    if (!L.length) L.push("Every question was filled.");
    return L;
  }
  var toCheck = (qs, results) => qs.filter((q) => !["ok", "kept"].includes(results[q.n]?.s)).length + Object.values(results).filter((r) => r.title).length;

  // src/core/runner.js
  var NEXT_TIMEOUT = 9e4;
  var MAX_PAGES = 60;
  var SAME_ERROR = 5e3;
  function flag(el, on) {
    el.style.outline = on ? "3px solid #e53935" : "";
    el.style.outlineOffset = on ? "4px" : "";
  }
  function createRunner({ platform, store, log, status, pictureStop = () => false, attention = () => {
  } }) {
    let running = false, stopped = false;
    async function handle(dq, q, st) {
      const block = q ? q.required : dq.required;
      const value = platform.valueState(dq);
      const edited = !!st.edited?.[dq.key];
      const unreadable = ["manual", "file", "order"].includes(dq.kind);
      if (edited && (value !== "none" || unreadable && !block)) {
        return value === "part" && block ? { s: "fail", m: "you left it half-filled", block } : { s: "kept" };
      }
      const personal = isPersonal(dq.title);
      const ans = q && st.answers[q.n];
      if (!q || personal || isBlank(ans)) {
        if (value === "full") return { s: "kept" };
        if (q && !personal && needsPicture(q)) return st.skipped?.[q.n] ? { s: "skipped", m: "picture skipped" } : { s: "wait" };
        return { s: "empty", m: q ? personal ? "personal - fill it in yourself" : "no answer" : "isn't in the extracted list", block: block && dq.kind !== "file" };
      }
      try {
        await platform.fill(dq, q, ans);
        if (platform.valueState(dq) !== "full") throw new Error("not completely filled");
      } catch (e) {
        return { s: "fail", m: e.message, block };
      }
      if (edited) {
        const { [dq.key]: _, ...rest } = store.get().edited || {};
        store.set({ edited: rest });
      }
      return { s: "ok" };
    }
    async function fillPage() {
      const st = store.get();
      const sig = platform.pageSig();
      const assigned = st.assigned || {};
      const used = new Set(Object.entries(assigned).filter(([k]) => k !== sig).flatMap(([, v]) => v));
      const mine = [], results = { ...st.results };
      const page = { sig, ok: 0, need: [], wait: 0 };
      for (const dq of platform.pageQuestions()) {
        if (stopped) break;
        flag(dq.el, false);
        const q = matchQuestion(dq, st.qs, used);
        if (q) {
          used.add(q.n);
          mine.push(q.n);
        }
        const title = dq.title.trim().slice(0, 50);
        const name = q ? `Q${q.n}` : `"${title}"`;
        const r = await handle(dq, q, st);
        if (q) results[q.n] = { s: r.s, m: r.m };
        else if (r.s === "empty") results["x:" + dq.key] = { s: r.s, title };
        else delete results["x:" + dq.key];
        if (r.s === "ok") page.ok++;
        if (r.s === "wait") page.wait++;
        if (r.s === "kept") log(`${name}: kept as it is`);
        if (r.s === "fail" || r.block) {
          log(`${r.s === "fail" ? "x" : "!"} ${name}: ${r.m}${r.block ? "" : " (optional - skipped)"}`);
          flag(dq.el, true);
        }
        if (r.block) page.need.push(dq.el);
      }
      store.set({ assigned: { ...assigned, [sig]: mine }, results });
      return page;
    }
    function finish(allPages) {
      store.set({ auto: false });
      if (!allPages) {
        status("");
        attention("page done");
        return log("Page done.");
      }
      platform.submitButton()?.scrollIntoView({ block: "center" });
      const st = store.get();
      log("DONE - review, then press Submit yourself.");
      const lines = summarize(st.qs, st.results || {}), n = toCheck(st.qs, st.results || {});
      lines.forEach((l) => log(l));
      status(n ? `Готово – перевір ${n}, потім надішли` : "Готово ✓ тепер надішли", lines.join("\n"));
      attention("done");
    }
    async function waitForNext(sig, errorsBefore) {
      const t0 = Date.now();
      let told = false;
      while (Date.now() - t0 < NEXT_TIMEOUT && !stopped) {
        if (platform.pageSig() !== sig && platform.ready()) return true;
        const t = Date.now() - t0;
        const errors = platform.errorText();
        if (errors && t > (errors === errorsBefore ? SAME_ERROR : 1e3)) return false;
        if (t > 8e3 && !told) {
          told = true;
          log("Slow page, still waiting...");
        }
        await sleep(50);
      }
      return false;
    }
    function countPage() {
      const { pages, seen } = store.get().trip || { pages: 0, seen: [] };
      const keys = platform.pageQuestions().map((d) => d.key);
      const ids2 = keys.length && keys.every((k) => k.startsWith("id:")) ? keys.join("|") : "";
      if (pages >= MAX_PAGES) return `Зупинено після ${MAX_PAGES} сторінок`;
      if (ids2 && seen.includes(ids2)) return "Форма повернулась на цю сторінку – перевір її";
      store.set({ trip: { pages: pages + 1, seen: ids2 ? [...seen, ids2] : seen } });
      return "";
    }
    async function run(allPages, resumed = false) {
      if (running) return;
      const st = store.get();
      running = true;
      stopped = false;
      if (!resumed) store.set({ trip: null });
      const halt = (msg, label = "", why = "stuck") => {
        store.set({ auto: false });
        log(msg);
        status(label);
        attention(why);
      };
      try {
        for (; ; ) {
          await waitFor(() => stopped || platform.ready(), 6e3);
          if (stopped) return halt("Stopped.", "", "stopped");
          const over = allPages && countPage();
          if (over) return halt(over + ".", over);
          status(`Сторінка ${platform.pageNumber()}… (натисни, щоб зупинити)`);
          const page = await fillPage();
          if (stopped) return halt("Stopped.", "", "stopped");
          log(`Page filled: ${page.ok} answer(s)${page.need.length ? `, ${page.need.length} need you (red)` : ""}`);
          if (page.need.length) {
            halt("Paused - fix the red ones, then press Fill again.", `Пауза – виправ червоні: ${page.need.length}`, "red");
            page.need[0].scrollIntoView({ block: "center" });
            return;
          }
          if (page.wait && pictureStop()) return halt(`Paused - ${page.wait} question(s) wait for their pictures.`, "", "pictures");
          const next = allPages && platform.nextButton();
          if (!next) return finish(allPages);
          if (!st.allPages) {
            log("Page done - press Next, then copy the questions again.");
            status("Сторінку заповнено – натисни «Далі», потім скопіюй знову");
            return attention("next page");
          }
          await sleep(120);
          if (stopped) return halt("Stopped.", "", "stopped");
          const errorsBefore = platform.errorText();
          store.set({ auto: true, lastSig: page.sig });
          next.click();
          if (!await waitForNext(page.sig, errorsBefore)) return stopped ? halt("Stopped.", "", "stopped") : halt("Next did not advance - look for red error text on the page.", "Застрягло – перевір помилки на сторінці");
          await sleep(200);
        }
      } catch (e) {
        halt("x " + e.message, "Помилка: " + e.message);
      } finally {
        running = false;
      }
    }
    function resume() {
      const st = store.get();
      if (!st.auto) return;
      if (platform.pageSig() === st.lastSig) {
        store.set({ auto: false });
        status("Застрягло – перевір помилки на сторінці");
        attention("stuck");
        return log("Still on the same page after Next - check for errors.");
      }
      log("Continuing on the next page...");
      run(true, true);
    }
    function stop() {
      store.set({ auto: false });
      if (running) {
        stopped = true;
        log("Stopping...");
        status("Зупиняю…");
      }
    }
    return { run, resume, stop, running: () => running };
  }

  // src/core/edits.js
  var NATIVE = 'input[type="radio"],input[type="checkbox"]';
  var CONTROL = NATIVE + ',[data-region="answer-label"],[role="radio"],[role="checkbox"],[role="option"],[role="button"],label';
  var DRAG = ".draghome,.marker,.sortableitem,.drop,.dropzone";
  var KEYED = NATIVE + ',[role="radio"],[role="checkbox"],[role="listbox"],.drop,.dropzone,.draghome,.marker,.sortableitem';
  function trackEdits(platform, store) {
    const mark = (e) => {
      if (!e.isTrusted || !(e.target instanceof Element)) return;
      if (e.target.closest(".questionflag")) return;
      const dq = platform.pageQuestions().find((d) => d.el.contains(e.target));
      if (!dq) return;
      const edited = store.get().edited || {};
      if (!edited[dq.key]) store.set({ edited: { ...edited, [dq.key]: 1 } });
    };
    const within = (e, sel) => e.target instanceof Element && e.target.closest(sel);
    document.addEventListener("input", (e) => {
      if (!within(e, NATIVE)) mark(e);
    }, true);
    document.addEventListener("click", (e) => {
      if (within(e, CONTROL)) mark(e);
    }, true);
    for (const t of ["mousedown", "touchstart"]) document.addEventListener(t, (e) => {
      if (within(e, DRAG)) mark(e);
    }, true);
    document.addEventListener("keydown", (e) => {
      if (/^( |Enter|Arrow|Esc)/.test(e.key) && within(e, KEYED)) mark(e);
    }, true);
  }

  // src/core/prompt.js
  var PROMPT_START = "Answer every question of this test.";
  var PICTURE_TAG = "PICTURE LATER - leave out now";
  var indent = (s) => s.replace(/\r?\n/g, "\n   ");
  var letters = (options) => options.map((o, i) => `${toLetter(i)}) ${o}`).join("   ");
  function blanksText(q) {
    const same = q.slots.length > 1 && q.slots.every((s) => s.options.length && s.options.join("\n") === q.slots[0].options.join("\n"));
    const lines = q.slots.map((s, i) => {
      const how = !s.options.length ? q.type === "blanks" ? "type the answer" : "" : same ? "" : letters(s.options) + (s.multi ? "   (several allowed)" : "");
      return `   [${i + 1}] ${[s.label, how].filter(Boolean).join(" -> ")}`;
    });
    if (!same) return lines;
    const menu = `   options for every blank: ${letters(q.slots[0].options)}`;
    return [...q.slots.some((s) => s.label) ? lines : [`   blanks 1 to ${q.slots.length}`], menu];
  }
  var LETTER_OPTION = (o) => /^[A-Za-z]$/.test(o);
  function questionsText(qs) {
    const L = [];
    const multiSection = qs.some((q) => q.section > 1);
    let sec = 0;
    for (const q of qs) {
      if (multiSection && q.section !== sec) {
        sec = q.section;
        L.push(`--- Section ${sec} ---`);
      }
      for (const n of q.notes || []) L.push(`(${n})`);
      const tags = [q.type, !canFill(q) && "OMIT", q.required && "required", needsPicture(q) && PICTURE_TAG];
      L.push(`Q${q.n} [${tags.filter(Boolean).join(", ")}] ${q.title}`);
      if (q.desc) L.push("   " + indent(q.desc));
      if (q.type === "grid") {
        q.rows.forEach((r, i) => L.push(`   row ${i + 1}: ${r}`));
        L.push(`   columns: ${q.cols.map((c, i) => `${toLetter(i)}) ${c}`).join("   ")}${q.multi ? "   (several per row allowed)" : ""}`);
      } else if (q.slots?.length) L.push(...blanksText(q));
      else {
        q.options.forEach((o, i) => L.push(`   ${toLetter(i)}) ${o}`));
        if (q.options.some(LETTER_OPTION)) L.push('   (the options are letters themselves: answer with both, like "B) ' + q.options[1 % q.options.length] + '")');
        if (q.scale && q.options.length) L.push(`   (scale: ${q.options[0]} = ${q.scale[0] || "?"} ... ${q.options.at(-1)} = ${q.scale[1] || "?"})`);
        if (q.other) L.push('   (+ "Other" with free text allowed)');
      }
      for (const n of q.after || []) L.push(`(${n})`);
      L.push("");
    }
    return L.join("\n");
  }
  function buildPrompt(qs, about = {}) {
    const has = (type2) => qs.some((q) => q.type === type2);
    return [
      `${PROMPT_START} Accuracy is the top priority.`,
      "Think carefully, but your reply must contain ONLY one ```json code block - no explanations.",
      "",
      'Keys are question ids "Q1", "Q2", ... Value format by type:',
      '- single choice / dropdown / linear scale / rating: "B" (exactly one letter)',
      '- checkboxes: ["A","C"] (all correct letters)',
      `- short text / paragraph: "answer text" (in the question's language; concise unless it asks for detail)`,
      '- grid: {"1":"B","2":"A"} (row number -> column letter; checkbox grid: {"1":["A","C"]})',
      has("blanks") && '- blanks: {"1":"B","2":"text"} (blank number -> its letter, or the text to type; answer every blank)',
      has("ordering") && '- ordering: ["C","A","B"] (all the letters, first to last)',
      has("points on picture") && '- points on picture: {"1":[40,65]} (item number -> [% from the left, % from the top] of the picture; several places: [[40,65],[10,20]]; leave out items that belong nowhere)',
      '- date: "YYYY-MM-DD"   time: "HH:MM" (24h)',
      '- if "Other" is allowed and no option fits: "Other: text"',
      "- marked OMIT, file upload, or personal questions (name, group, email, ...): leave out",
      qs.some(needsPicture) && `- marked ${PICTURE_TAG}: you can't see its picture yet, so leave it out. Later in this chat I will send pictures labelled with the question id (like "Q12" in a corner; picture options labelled A, B, C). Then reply with only those keys, in the same JSON format. If every question waits for a picture, reply now with an empty JSON object.`,
      "",
      // The "..." keeps it from being valid JSON: the prompt pasted back must not parse as a reply.
      'Example reply: ```json {"Q1":"B","Q2":["A","D"],"Q3":"O(n log n)", ...} ```',
      "",
      about.title ? `=== FORM: ${about.title} ===` : "",
      about.desc || "",
      "",
      "=== QUESTIONS ===",
      "",
      questionsText(qs)
    ].filter((l) => l !== false).filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  }

  // src/core/reply.js
  function closingBrace(t, start) {
    let depth = 0, str = false;
    for (let i = start; i < t.length; i++) {
      const c = t[i];
      if (str) {
        if (c === "\\") i++;
        else if (c === '"') str = false;
      } else if (c === '"') str = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) return i + 1;
    }
    return -1;
  }
  function tolerantParse(s) {
    const noTrailing = s.replace(/,\s*([}\]])/g, "$1");
    let first;
    for (const v of [s, noTrailing, noTrailing.replace(/[“”]/g, '"')]) {
      try {
        return JSON.parse(v);
      } catch (e) {
        first ??= e;
      }
    }
    throw first;
  }
  var qKeys = (o) => Object.keys(o).filter((k) => /^\s*q?(uestion)?\s*\d+\s*$/i.test(k));
  var named2 = (o) => qKeys(o).some((k) => /q/i.test(k));
  var STARTS_LIKE_ANSWERS = /^\{\s*["“]\s*q?(uestion)?\s*\d+\s*["”]/i;
  function parseAnswers(text, { allowEmpty = false } = {}) {
    const t = String(text ?? "");
    let found = [], error = null, broken = /["“]\s*q\s*\d+\s*["”]/i.test(t);
    const consider = (s) => {
      try {
        found.push(tolerantParse(s));
        return true;
      } catch (e) {
        error ??= e;
        return false;
      }
    };
    for (let i = t.indexOf("{"); i >= 0; i = t.indexOf("{", i)) {
      const end = closingBrace(t, i);
      if (end > 0 && consider(t.slice(i, end))) {
        i = end;
        continue;
      }
      if (STARTS_LIKE_ANSWERS.test(t.slice(i, i + 40))) broken = true;
      i++;
    }
    if (broken && !found.some(named2)) {
      const expectNamed = /["“]\s*q\s*\d+\s*["”]/i.test(t);
      found = [];
      const a = t.indexOf("{"), b = t.lastIndexOf("}");
      if (a >= 0 && b > a) consider(t.slice(a, b + 1));
      if (!found.length || expectNamed && !found.some(named2)) throw new Error(error?.message || "the JSON is incomplete");
    }
    const withQ = found.filter(named2);
    const all = withQ.length ? withQ : found.sort((x, y) => qKeys(y).length - qKeys(x).length).slice(0, 1);
    const out = {};
    for (const o of all) for (const k of qKeys(o)) out[+k.match(/\d+/)[0]] = o[k];
    if (!Object.keys(out).length && !(allowEmpty && found.some((o) => o && typeof o === "object" && !Array.isArray(o) && !Object.keys(o).length))) throw new Error("no JSON answers found in the pasted text");
    return out;
  }

  // src/core/validate.js
  var ONE = ["single choice", "dropdown", "linear scale", "rating"];
  function shapeProblem(q, a) {
    if (q.type === "grid") {
      if (a === null || typeof a !== "object") return "expected one answer per row";
      const rows = Object.values(a);
      if (!q.multi && rows.some((v) => asList(v).length > 1)) return "several answers in one row";
      const answered = rows.filter((v) => q.multi && Array.isArray(v) || !isBlank(v)).length;
      return answered < q.rows.length ? `${q.rows.length - answered} row(s) without an answer` : "";
    }
    if (ONE.includes(q.type)) return asList(a).length > 1 ? "several answers for a single-choice question" : "";
    if (q.options.length) return "";
    if (q.slots?.length) {
      if (a !== null && typeof a === "object") return "";
      return q.slots.length > 1 ? "expected one answer per blank" : "";
    }
    let s;
    try {
      s = plainText(a);
    } catch (e) {
      return e.message;
    }
    if (q.type === "date" && !/\d{4}-\d{1,2}-\d{1,2}/.test(s)) return `expected a date, got "${s}"`;
    if (q.type === "time" && !/\d{1,2}:\d{2}/.test(s)) return `expected a time, got "${s}"`;
    return "";
  }
  function validate(qs, answers) {
    const problems = [], missing = [], waiting = [], notes = [];
    for (const q of qs) {
      if (!canFill(q)) continue;
      const a = answers[q.n];
      if (isBlank(a)) {
        if (needsPicture(q)) waiting.push(`Q${q.n}`);
        else if (q.required) problems.push(`Q${q.n}: no answer (required)`);
        else missing.push(`Q${q.n}`);
        continue;
      }
      const shape = shapeProblem(q, a);
      if (shape) problems.push(`Q${q.n}: ${shape}`);
      if (q.type === "ordering" && asList(a).length !== q.options.length) problems.push(`Q${q.n}: expected all ${q.options.length} items`);
      const opts = q.type === "grid" ? q.cols : q.options;
      if (!opts.length) continue;
      const given = q.type !== "grid" ? asList(a) : typeof a === "object" ? Object.values(a).flatMap(asList).filter((x) => !isBlank(x)) : [];
      for (const x of given) {
        try {
          const r = resolveChoice(x, opts);
          if (r.other !== void 0 && !q.other) problems.push(`Q${q.n}: this question has no "Other" option`);
          if (r.loose) notes.push(`Q${q.n}: read "${tidy(x)}" as "${r.value}"`);
        } catch (e) {
          problems.push(`Q${q.n}: ${e.message}`);
        }
      }
    }
    return { problems, missing, waiting, notes };
  }

  // src/ui/dom.js
  function h(tag2, props = {}, ...kids) {
    const e = document.createElement(tag2);
    for (const [k, v] of Object.entries(props)) {
      if (k === "style") Object.assign(e.style, v);
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e[k] = v;
    }
    e.append(...kids.flat().filter((k) => k != null));
    return e;
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
    }
    const ta = h("textarea", { value: text, style: { position: "fixed", opacity: "0" } });
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
    }
    ta.remove();
    return ok;
  }

  // src/ui/hide.js
  var KEY2 = "gfh_ui";
  var read3 = () => {
    try {
      return sessionStorage.getItem(KEY2) || "open";
    } catch {
      return "open";
    }
  };
  var save = (m) => {
    try {
      sessionStorage.setItem(KEY2, m);
    } catch {
    }
  };
  function createHider(panel, tab) {
    let mode = read3();
    const apply = () => {
      panel.style.display = mode === "open" ? "flex" : "none";
      tab.style.display = mode === "small" ? "block" : "none";
    };
    const set = (m) => {
      mode = m;
      save(m);
      apply();
    };
    apply();
    document.addEventListener("keydown", (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || !["KeyG", "KeyQ"].includes(e.code)) return;
      e.preventDefault();
      set(mode === "hidden" ? "open" : "hidden");
    });
    return {
      show: () => set("open"),
      shrink: () => set("small"),
      toggle: () => set(mode === "hidden" ? "open" : "hidden"),
      mode: () => mode
    };
  }

  // src/ui/panel.js
  var COLOR = "#673ab7";
  var FONT = "17px system-ui, sans-serif";
  var DEFAULTS = { copy: "1. Скопіювати питання", fill: "3. Заповнити відповіді" };
  var HINTS = { start: "2. Встав сюди відповідь AI", copied: "2. Відкрий будь-який надійний AI (Claude, ChatGPT, Gemini), натисни там Ctrl+V і надішли. Потім скопіюй відповідь і встав сюди." };
  var box = { width: "100%", boxSizing: "border-box", margin: "0", borderRadius: "10px", font: FONT, lineHeight: "1.3" };
  var corner = { position: "fixed", right: "16px", bottom: "16px", zIndex: "2147483647" };
  function createPanel(actions) {
    const button = (id, onclick) => h("button", {
      type: "button",
      id: `gfh-${id}`,
      ariaLive: "polite",
      textContent: DEFAULTS[id],
      onclick,
      style: { ...box, padding: "13px 10px", border: `2px solid ${COLOR}`, cursor: "pointer", whiteSpace: "normal" }
    });
    const buttons = { copy: button("copy", actions.copy), fill: button("fill", actions.fill) };
    const reply = h("textarea", {
      id: "gfh-reply",
      placeholder: HINTS.start,
      ariaLabel: "Відповідь AI",
      style: { ...box, height: "96px", padding: "10px", border: "2px solid #ccc", resize: "vertical", background: "#fff", color: "#202124" },
      onpaste: () => setTimeout(actions.paste, 0)
    });
    const step = h("div", { id: "gfh-step", role: "status", style: { font: "15px/1.4 system-ui, sans-serif", color: "#5f6368" } });
    const skip = h("a", {
      id: "gfh-skip",
      href: "#",
      textContent: "пропустити цю картинку",
      title: "Питання залишиться порожнім – зробиш його сам",
      style: { display: "none", font: "14px system-ui, sans-serif", color: "#5f6368", alignSelf: "flex-end" },
      onclick: (e) => {
        e.preventDefault();
        actions.skip?.();
      }
    });
    const small = h("button", {
      type: "button",
      id: "gfh-small",
      textContent: "—",
      title: "Згорнути (Alt+G – сховати зовсім)",
      ariaLabel: "Згорнути",
      style: { position: "absolute", top: "2px", right: "6px", border: "none", background: "none", color: "#5f6368", font: "bold 16px system-ui, sans-serif", cursor: "pointer", padding: "2px 6px" },
      onclick: () => hider.shrink()
    });
    const root = h("div", {
      id: "gfh-panel",
      style: {
        ...corner,
        width: "320px",
        maxWidth: "calc(100vw - 32px)",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        padding: "22px 14px 14px",
        background: "#fff",
        borderRadius: "16px",
        boxShadow: "0 6px 28px rgba(0,0,0,.28)"
      }
    }, small, buttons.copy, reply, buttons.fill, step, skip);
    const tab = h("button", {
      type: "button",
      id: "gfh-tab",
      textContent: "GF",
      title: "Відкрити GF Helper (Alt+G)",
      style: { ...corner, display: "none", padding: "8px 12px", border: "none", borderRadius: "10px", background: COLOR, color: "#fff", font: "bold 15px system-ui, sans-serif", cursor: "pointer", boxShadow: "0 4px 16px rgba(0,0,0,.25)" },
      onclick: () => hider.show()
    });
    document.body.append(root, tab);
    const hider = createHider(root, tab);
    return {
      show: hider.show,
      toggle: hider.toggle,
      replyText: () => reply.value,
      clearReply() {
        reply.value = "";
      },
      hint(id) {
        reply.placeholder = HINTS[id];
      },
      focusReply: () => reply.focus({ preventScroll: true }),
      // No text = back to the normal label.
      label(id, text, details = "") {
        buttons[id].textContent = text || DEFAULTS[id];
        buttons[id].title = details;
      },
      // Paints the button to press next in solid colour. null: none.
      next(id) {
        for (const [k, b] of Object.entries(buttons)) Object.assign(b.style, k === id ? { background: COLOR, color: "#fff" } : { background: "#fff", color: COLOR });
      },
      step(text) {
        step.textContent = text || "";
        step.style.display = text ? "block" : "none";
      },
      skipLink(on) {
        skip.style.display = on ? "block" : "none";
      },
      // A bar at the top of the panel (e.g. «нова версія»).
      notice(el) {
        small.after(el);
      }
    };
  }

  // src/core/version.js
  function versionOf(text) {
    return String(text ?? "").match(/^\/\/\s*@version\s+(\d+(?:\.\d+)*)\s*$/m)?.[1] ?? null;
  }
  function newer(a, b) {
    const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }

  // src/ui/update-bar.js
  var KEY3 = "gfh_update_check";
  var HOUR = 36e5;
  function remembered() {
    try {
      const seen = JSON.parse(localStorage.getItem(KEY3));
      const age = Date.now() - seen.at;
      return age >= 0 && age < HOUR ? seen : null;
    } catch {
      return null;
    }
  }
  function remember(latest) {
    try {
      localStorage.setItem(KEY3, JSON.stringify({ at: Date.now(), latest }));
    } catch {
    }
  }
  async function latestVersion() {
    const seen = remembered();
    if (seen) return seen.latest;
    let latest = null;
    try {
      const r = await fetch("https://raw.githubusercontent.com/GrappurA/gf-moodle/main/gf-helper.user.js", { cache: "no-store", credentials: "omit" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      latest = versionOf(await r.text());
      if (!latest) throw new Error("no @version in the file");
    } catch (e) {
      console.log("[GF Helper] Update check failed: " + e.message);
    }
    remember(latest);
    return latest;
  }
  function bar(latest) {
    return h(
      "a",
      {
        id: "gfh-update",
        href: "https://raw.githubusercontent.com/GrappurA/gf-moodle/main/gf-helper.user.js",
        target: "_blank",
        rel: "noopener",
        role: "alert",
        title: `У тебе ${"1.13"}, нова ${latest}`,
        style: {
          display: "block",
          padding: "10px 12px",
          borderRadius: "10px",
          background: "#1a73e8",
          color: "#fff",
          font: "15px/1.4 system-ui, sans-serif",
          textDecoration: "none",
          cursor: "pointer"
        }
      },
      h("b", { textContent: `Є нова версія GF Helper (${latest}). Натисни тут.` }),
      h("div", { textContent: "Відкриється нова вкладка: натисни там кнопку «Оновити» (Update). Потім повернись сюди і натисни F5." })
    );
  }
  async function checkForUpdate(panel) {
    const latest = await latestVersion();
    if (latest && newer(latest, "1.13") && !document.querySelector("#gfh-update")) panel.notice(bar(latest));
  }

  // src/ui/picture-copy.js
  var PAD = 12;
  var GAP = 10;
  var MAX_W = 1400;
  function tag(ctx, text, x, y, size) {
    ctx.font = `bold ${size}px sans-serif`;
    const w = ctx.measureText(text).width + size * 0.8, h2 = size * 1.5;
    ctx.fillStyle = "#1a73e8";
    ctx.fillRect(x, y, w, h2);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + size * 0.4, y + h2 / 2);
  }
  var sizeOf = (img) => ({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
  function drawPictures(parts, title) {
    const scale = (p) => Math.min(1, MAX_W / Math.max(1, sizeOf(p.img).w));
    const own = parts.filter((p) => !p.letter), opts = parts.filter((p) => p.letter);
    const optH = opts.length ? Math.min(260, Math.max(...opts.map((p) => sizeOf(p.img).h))) : 0;
    const optW = (p) => sizeOf(p.img).w * Math.min(1, optH / Math.max(1, sizeOf(p.img).h));
    const width = Math.max(240, ...own.map((p) => sizeOf(p.img).w * scale(p)), opts.reduce((s, p) => s + optW(p) + GAP, -GAP)) + PAD * 2;
    const height = own.reduce((s, p) => s + sizeOf(p.img).h * scale(p) + GAP, PAD) + (opts.length ? optH + GAP : 0) + PAD;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width);
    canvas.height = Math.ceil(height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let y = PAD;
    for (const p of own) {
      const k = scale(p), { w, h: h2 } = sizeOf(p.img);
      ctx.drawImage(p.img, PAD, y, w * k, h2 * k);
      y += h2 * k + GAP;
    }
    let x = PAD;
    for (const p of opts) {
      const w = optW(p);
      ctx.drawImage(p.img, x, y, w, optH);
      tag(ctx, p.letter, x, y, 18);
      x += w + GAP;
    }
    tag(ctx, title, PAD, PAD, 22);
    return canvas;
  }
  var toBlob = (canvas) => new Promise((ok, fail) => {
    try {
      canvas.toBlob((b) => b ? ok(b) : fail(new Error("empty picture")), "image/png");
    } catch (e) {
      fail(e);
    }
  });
  async function copyPicture(parts, title, log = () => {
  }) {
    try {
      if (!parts.length || !window.ClipboardItem || !navigator.clipboard?.write) throw new Error("this browser cannot copy pictures");
      for (const p of parts) if (!p.img.complete || !sizeOf(p.img).w) throw new Error("a picture did not load");
      const blob = await toBlob(drawPictures(parts, title));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      window.__gfhLastPicture = { title, size: blob.size };
      return true;
    } catch (e) {
      log(`! Could not copy the picture of ${title} - ${e.message}`);
      return false;
    }
  }

  // src/ui/ring.js
  var BLUE = "#1a73e8";
  var ringed = null;
  function addStyle() {
    if (document.querySelector("#gfh-ring-style")) return;
    document.head.append(h("style", {
      id: "gfh-ring-style",
      textContent: `@keyframes gfh-ring { 0% { box-shadow: 0 0 0 0 ${BLUE}80; } 70%, 100% { box-shadow: 0 0 0 12px ${BLUE}00; } }`
    }));
  }
  function ring(el, scroll = true) {
    unring();
    if (!el) return;
    addStyle();
    ringed = el;
    el.dataset.gfhRing = "1";
    Object.assign(el.style, { outline: `3px solid ${BLUE}`, outlineOffset: "4px", animation: "gfh-ring 1.6s infinite" });
    if (scroll) el.scrollIntoView({ block: "center" });
  }
  function unring() {
    if (ringed?.dataset.gfhRing) {
      delete ringed.dataset.gfhRing;
      Object.assign(ringed.style, { outline: "", outlineOffset: "", animation: "" });
    }
    ringed = null;
  }

  // src/picture-step.js
  var SAME_CHAT = "у той самий чат з AI";
  function createPictureStep({ platform, store, panel, log }) {
    function pairs() {
      const { qs } = store.get(), used = /* @__PURE__ */ new Set();
      return platform.pageQuestions().map((dq) => {
        const q = qs && matchQuestion(dq, qs, used);
        if (q) used.add(q.n);
        return { dq, q };
      }).filter((p) => p.q);
    }
    function rounds() {
      const st = store.get();
      const waiting = new Set(waitingFor(st.qs || [], st.answers, st.skipped).map((q) => q.n));
      const list = [], byPicture = /* @__PURE__ */ new Map();
      for (const { dq, q } of pairs()) {
        if (!waiting.has(q.n)) continue;
        const above = platform.pictures?.(dq, q).above;
        const shared = above && byPicture.get(above);
        if (shared) {
          shared.ns.push(q.n);
          continue;
        }
        const r = { ns: [q.n] };
        if (above) byPicture.set(above, r);
        list.push(r);
      }
      return list.map((r) => ({ ns: r.ns, title: r.ns.map((n) => "Q" + n).join(", ") }));
    }
    function partsOf(round) {
      const found = pairs().filter((p) => round.ns.includes(p.q.n));
      const parts = [];
      let target = found[0]?.dq.el;
      for (const { dq, q } of found) {
        const pic = platform.pictures?.(dq, q) || { own: [], options: [] };
        if (pic.above && !parts.some((p) => p.img === pic.above)) {
          parts.unshift({ img: pic.above });
          target = pic.above.closest('[role="listitem"]') || pic.above;
        }
        parts.push(...pic.own.map((img) => ({ img })), ...pic.options);
      }
      return { parts: parts.filter((p, i) => parts.findIndex((x) => x.img === p.img) === i), target };
    }
    const state = () => store.get().pics;
    const active = () => !!state() && state().sig === platform.pageSig();
    function show() {
      const p = state();
      if (!active()) return;
      const { list, i, shot, copied, fresh } = p;
      const of = list.length > 1 ? ` (${Math.min(i + 1, list.length)} з ${list.length})` : "";
      panel.skipLink(i < list.length);
      if (i >= list.length) {
        unring();
        panel.label("copy", copied ? "Картинки скопійовано ✓" : "");
        panel.next(copied ? null : "fill");
        panel.step(!copied ? "Натисни 3, щоб іти далі" : `${fresh ? `Встав (Ctrl+V) ${SAME_CHAT} і надішли` : "Надішли в AI (у тому самому чаті)"}. Потім скопіюй відповідь AI і встав у поле нижче`);
        if (copied) panel.focusReply();
        return;
      }
      const { title } = list[i];
      ring(partsOf(list[i]).target);
      panel.next("copy");
      if (shot) {
        panel.label("copy", `Готово, далі${of}`);
        panel.step(`Не вдалося скопіювати. Натисни Win+Shift+S і обведи питання в синій рамці. Встав (Ctrl+V) ${SAME_CHAT} і напиши «${title}». Не надсилай ще. Потім натисни кнопку вгорі`);
      } else {
        panel.label("copy", `Скопіювати картинку ${title}${of}`);
        panel.step(fresh ? `Встав (Ctrl+V) ${SAME_CHAT}. Не надсилай ще. Потім натисни кнопку вгорі – скопіюється наступна` : "Тут питання з картинкою. Натисни кнопку вгорі – картинка скопіюється");
      }
    }
    function advance(patch) {
      store.set({ pics: { ...state(), shot: false, fresh: false, i: state().i + 1, ...patch } });
      show();
    }
    function start() {
      const list = rounds();
      if (!list.length) return false;
      store.set({ pics: { sig: platform.pageSig(), list, i: 0, shot: false, copied: 0, fresh: false } });
      log(`Pictures on this page: ${list.map((r) => r.title).join(" | ")}`);
      panel.clearReply();
      show();
      return true;
    }
    async function copy() {
      const p = state();
      if (p.i >= p.list.length) return show();
      if (p.shot) return advance({ copied: p.copied + 1 });
      const round = p.list[p.i];
      const { parts } = partsOf(round);
      if (await copyPicture(parts, round.title, log)) {
        log(`Picture copied: ${round.title}`);
        advance({ copied: p.copied + 1, fresh: true });
      } else {
        store.set({ pics: { ...p, shot: true } });
        show();
      }
    }
    function skip() {
      const p = state();
      if (!active() || p.i >= p.list.length) return;
      const skipped = { ...store.get().skipped };
      for (const n of p.list[p.i].ns) skipped[n] = true;
      store.set({ skipped });
      log(`Skipped picture: ${p.list[p.i].title}`);
      advance({});
    }
    function clear() {
      if (store.get().pics) store.set({ pics: null });
      unring();
      panel.skipLink(false);
      panel.label("copy");
    }
    return { start, show, copy, skip, clear, active };
  }

  // src/ui/steps.js
  var STEPS = {
    start: "Натисни 1, щоб скопіювати питання",
    copied: "Тепер відкрий AI, натисни там Ctrl+V і надішли. Потім скопіюй відповідь AI і встав у поле",
    pasted: "Тепер натисни 3",
    running: "",
    red: "Виправ питання в червоній рамці сам, потім натисни 3",
    done: "Перевір відповіді і надішли тест сам",
    "page done": "Перевір відповіді на цій сторінці",
    "next page": "Натисни «Далі» на сторінці, потім 1 знову",
    stuck: "Подивись, чи є на сторінці червоний текст помилки. Потім натисни 3",
    stopped: "Зупинено. Натисни 3, щоб продовжити"
  };

  // src/app.js
  function startApp(platform) {
    const store = createStore(`${platform.id}:${platform.formKey()}`);
    let reading = false;
    let uncopied = null;
    function log(msg) {
      console.log("[GF Helper] " + msg);
      store.set({ log: [...store.get().log || [], msg].slice(-150) });
    }
    async function extract3() {
      const { qs, about, allPages } = await platform.extract(log);
      store.set({ qs, about, allPages, qsSig: platform.pageSig(), answers: null, assigned: {}, results: {}, auto: false, lastSig: null, log: [], pics: null, skipped: {} });
      log(`${qs.length} questions (${allPages ? "all pages" : "THIS PAGE ONLY - repeat on every page"}).`);
      return { qs, text: buildPrompt(qs, about) };
    }
    async function copy() {
      if (reading || runner.running()) return;
      if (picture.active()) return picture.copy();
      reading = true;
      try {
        panel.label("copy", "Читаю питання…");
        const { qs, text } = uncopied || await extract3();
        uncopied = null;
        if (!qs.length) return panel.label("copy", "Тут немає питань");
        if (qs.some(canFill) && !await copyText(text)) {
          uncopied = { qs, text };
          return panel.label("copy", "Готово – натисни ще раз, щоб скопіювати");
        }
        const mine = qs.filter(canFill).length, yours = qs.length - mine;
        if (!mine) {
          panel.next("copy");
          return panel.label("copy", qs.length === 1 ? "Це питання треба зробити вручну" : `Усі питання тут (${qs.length}) треба зробити вручну`);
        }
        panel.clearReply();
        panel.next("copy");
        panel.label("fill");
        panel.focusReply();
        panel.hint("copied");
        panel.step(STEPS.copied);
        const pics = qs.filter(needsPicture);
        if (pics.length) log(`Pictures later: ${ids(pics)}`);
        const hand = yours ? ` (вручну ${yours}: ${qs.filter((q) => !canFill(q)).map((q) => "Q" + q.n).slice(0, 4).join(", ")}${yours > 4 ? "…" : ""})` : "";
        const scope = store.get().allPages ? "" : " (лише ця сторінка)";
        const later = pics.length ? ` (з картинками пізніше: ${pics.length})` : "";
        panel.label("copy", `Скопійовано ✓ питань: ${mine}${scope}${later}${hand}`, ids(pics));
      } catch (e) {
        log("x " + e.message);
        panel.label("copy", "Не вдалося прочитати – спробуй ще раз", e.message);
      } finally {
        reading = false;
      }
    }
    function paste() {
      const { qs } = store.get();
      if (!qs) {
        panel.label("fill", "Спершу натисни кнопку вгорі");
        return false;
      }
      const text = panel.replyText();
      try {
        const wanted = qs.filter(canFill);
        const added = parseAnswers(text, { allowEmpty: wanted.every(needsPicture) });
        if (wanted.length && !wanted.some((q) => !isBlank(added[q.n])) && !wanted.every(needsPicture)) throw new Error("none of these answers belong to this form");
        const answers = mergeAnswers(store.get().answers, added);
        const v = validate(qs, answers);
        const got = wanted.filter((q) => !isBlank(answers[q.n])).length;
        const now = wanted.length - v.waiting.length;
        store.set({ answers });
        log(`Parsed ${got}/${wanted.length} answers.`);
        [...v.problems.map((p) => "! " + p), ...v.notes].forEach(log);
        if (v.missing.length) log(`! No answer (optional): ${v.missing.join(", ")}`);
        if (v.waiting.length) log(`Waiting for pictures: ${v.waiting.join(", ")}`);
        panel.label("fill", got < now ? `3. Заповнити ${got} з ${now} відповідей` : "", v.problems.join("\n"));
        panel.next("fill");
        if (!picture.active()) panel.step(STEPS.pasted);
        return true;
      } catch (e) {
        log("x Could not parse reply: " + e.message);
        panel.label("fill", text.includes(PROMPT_START) ? "Це запит – встав відповідь AI" : "Неправильна відповідь – встав ще раз", e.message);
        return false;
      }
    }
    function ready() {
      if (panel.replyText().trim() ? !paste() : false) return false;
      const st = store.get();
      if (!st.qs) panel.label("fill", "Спершу натисни кнопку вгорі");
      else if (!st.allPages && st.qsSig !== platform.pageSig()) panel.label("fill", "Нова сторінка – натисни кнопку вгорі ще раз");
      else if (!st.answers) panel.label("fill", "Спершу встав відповідь AI у поле");
      else return true;
      return false;
    }
    const panel = createPanel({
      copy,
      paste,
      skip: () => picture.skip(),
      fill() {
        if (runner.running()) return runner.stop();
        if (reading || !ready()) return;
        picture.clear();
        panel.step(STEPS.running);
        runner.run(true);
      }
    });
    const picture = createPictureStep({ platform, store, panel, log });
    const attention = (why) => {
      panel.show();
      if (why !== "pictures") panel.step(STEPS[why] ?? "");
    };
    const runner = createRunner({ platform, store, log, status: (text, details) => panel.label("fill", text, details), pictureStop: picture.start, attention });
    panel.next(store.get().answers ? "fill" : "copy");
    panel.step(store.get().auto ? STEPS.running : store.get().answers ? STEPS.pasted : STEPS.start);
    if (picture.active()) picture.show();
    trackEdits(platform, store);
    checkForUpdate(panel);
    runner.resume();
    return { toggle: panel.toggle, show: panel.show, fillPage: () => ready() && (picture.clear(), runner.run(false)) };
  }

  // src/ui/old-copy.js
  function warnOldCopy() {
    if (document.querySelector("#gfh-old-copy")) return;
    const bar2 = h("div", {
      id: "gfh-old-copy",
      role: "alert",
      style: {
        position: "fixed",
        top: "0",
        left: "0",
        right: "0",
        zIndex: "2147483647",
        padding: "14px 16px",
        boxSizing: "border-box",
        background: "#b3261e",
        color: "#fff",
        font: "17px system-ui, sans-serif",
        textAlign: "center",
        cursor: "pointer"
      },
      onclick: () => bar2.remove(),
      textContent: "У тебе два GF Helper. Відкрий Tampermonkey → Панель керування, видали старіший і онови сторінку. (Натисни, щоб закрити)"
    });
    document.body.append(bar2);
  }

  // src/ui/start-hint.js
  function showStartHint() {
    if (document.body.id !== "page-mod-quiz-view") return false;
    const button = document.querySelector(".quizstartbuttondiv button, .quizstartbuttondiv input[type=submit]");
    if (!button) return true;
    if (document.querySelector("#gfh-start-hint")) return true;
    ring(button, false);
    const label = (button.textContent || button.value || "").trim() || "Спроба тесту";
    const box2 = h(
      "div",
      {
        id: "gfh-start-hint",
        role: "status",
        title: "Натисни, щоб закрити",
        style: {
          margin: "12px 0",
          padding: "12px 16px",
          maxWidth: "520px",
          borderRadius: "10px",
          cursor: "pointer",
          background: "#e8f0fe",
          border: `2px solid ${BLUE}`,
          color: "#202124",
          font: "16px/1.45 system-ui, sans-serif"
        },
        onclick: () => box2.remove()
      },
      h("b", { textContent: "GF Helper працює. " }),
      `Натисни синю кнопку «${label}». Після цього з'явиться панель GF Helper з питаннями.`
    );
    (button.closest(".quizstartbuttondiv") || button).after(box2);
    return true;
  }

  // src/main.js
  function main() {
    if (location.hostname === "localhost" && location.pathname.startsWith("/gf-helper-setup/")) {
      document.documentElement.dataset.gfHelper = "1.13";
      return;
    }
    const other = window.__gfh;
    if (other) {
      if (!other.reopen || Date.now() - other.startedAt < 5e3) warnOldCopy();
      other.reopen?.();
      return;
    }
    if (showStartHint()) return;
    const platform = detectPlatform();
    if (!platform) return;
    const app = startApp(platform);
    window.__gfh = {
      fillPage: app.fillPage,
      reopen: app.show,
      startedAt: Date.now(),
      // Only older copies call these: v1.5 `show`, before that `toggle`. Both used to hide the panel.
      show: warnOldCopy,
      toggle: warnOldCopy
    };
  }
  main();
})();
