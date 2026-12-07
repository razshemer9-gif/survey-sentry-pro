"use strict";
/*
 * בקר בטיחות — a standalone app for one report: the safety controller's site
 * visit, after the form "טופס מנחה לבקר". The checklist, the wording and the
 * printed layout follow the בקר בטיחות report of the main app
 * (src/lib/safety-controller.ts, src/components/PrintableReport.tsx), but
 * nothing is shared with it: no login, no server, no database. Reports are
 * kept in this browser's IndexedDB; the PDF is drawn here and shared from here.
 */
(() => {
  // ── The form ───────────────────────────────────────────────────────────────
  const TITLE = "טופס מנחה לבקר";
  const SUBTITLE = 'לפי תקנה 2א לתקנות הבטיחות בעבודה (עבודות בנייה) (תיקון), התשפ"ו-2025';
  const NOTE = "תחילה: 16.10.2026 | מסמך עבודה מנחה, שאינו מחליף את הוראות הדין";
  const EXTRA_TOPIC = "נושאים נוספים";
  const STATUS = { ok: "תקין", bad: "לא תקין" };

  const CHECKLIST = [
    ["ניהול סיכונים", "קיימת תוכנית בטיחות לאתר מאושרת ומעודכנת"],
    ["ניהול סיכונים", "התוכנית חתומה על ידי הגורמים הרלוונטיים"],
    ["ניהול סיכונים", "בתוכנית הוגדרו משאבים לבטיחות"],
    ["ניהול סיכונים", "קיום סקרי סיכונים עדכני בהתאם לפעילות האתר"],
    ["ניהול סיכונים", "זוהו סיכונים בלתי קבילים במסגרת הבקרה"],
    ["ניהול סיכונים", "ניתן מענה לסיכונים בהתאם לתוכנית הבטיחות"],
    ["ניהול סיכונים", "בדוק סקר סיכונים אחרון שהוא תואם לפעילות בפועל ולשלבי העבודה באתר"],
    ["הדרכות והכשרות", "העובדים עברו הדרכת בטיחות של האתר כנדרש"],
    ["הדרכות והכשרות", "נמסר לעובדים מידע עדכני בדבר הסיכונים הקיימים בעמדת העבודה שאליהם הם חשופים"],
    ["הדרכות והכשרות", "עובדים בתפקידים ייעודיים בעלי הסמכה בתוקף"],
    ["הדרכות והכשרות", "מתקיימים תדריכי בטיחות שוטפים + הדרכות בוקר"],
    ["ארגון הבטיחות באתר", "מעברים נקיים ממכשולים, מעברים בטוחים, דרכי גישה, משטחי עבודה יציבים, סדר וניקיון, שמירה על שטח סטרילי, תאורה נאותה, פתחים, גידור ההיקפי של האתר."],
    ["ציוד מגן אישי", "ציוד מגן אישי מסופק, תקין, מותאם לעבודה ונעשה בו שימוש בפועל באתר."],
    ["פנקס כללי", "הפנקס הכללי מנוהל כנדרש, מעודכן ומשמש ככלי בקרה פעיל באתר של מנהל העבודה."],
    ["תוכניות הנדסיות", "העבודה מתבצעת בהתאם לתוכניות הנדסיות מאושרות, מעודכנות ומיושמות בפועל באתר. קיימת התאמה בין הביצוע בפועל לבין התוכניות באתר."],
    ["כלים טעוני בדיקה באתר", "הציוד והכלים טעוני הבדיקה נבדקו, תקינים ובעלי אישור בתוקף"],
    ["תוכנית הבטיחות", "קיימת תוכנית בטיחות מאושרת ומעודכנת באתר"],
    ["תוכנית הבטיחות", "התוכנית משקפת את שלבי העבודה והפעילות בפועל"],
    ["תוכנית הבטיחות", "קיימת התאמה בין הסיכונים המוגדרים בתוכנית לבין הסיכונים בשטח"],
    ["תוכנית הבטיחות", "אמצעי הבקרה המוגדרים בתוכנית מיושמים בפועל באתר"],
    ["תוכנית הבטיחות", "תוכנית הבטיחות מיושמת בפועל ומשקפת את תנאי העבודה והסיכונים באתר"],
    ["גידור האתר ובקרת כניסה", "האתר מגודר ומבוקר אשר מונע גישה לא מורשית ושומר על הפרדה מהציבור"],
    ["גידור למניעת נפילה", "קיימים אמצעי הגנה תקניים למניעת נפילה ומיושמים בפועל בכל אזור מסוכן באתר כגון: מרפסות, פירים, פתחים, גגות"],
    ["חשמל", "לוחות חשמל עברו בדיקה, סימון ברור, תקינות מפסקי פחת, קיום הארקה, כבלים מבודדים, סביבה"],
    ["הנפת מטענים", "אתת מוסמך, סימון עומסים, קשירה ואחיזה, תקשורת בין האתת למנופאי, קשר עין עם המטען"],
    ["עבודה בגובה", "עובדים בעלי הסמכה בתוקף, הדרכה לפי תחומי העבודה (גגות, פיגומים..) אמצעי הגנה לעבודה בגובה"],
    ["הדרכות עובדים", "העובדים עברו הדרכת בטיחות כללית והדרכת בטיחות ספציפית לאתר העבודה."],
    ["וידוא העובדים את הסיכונים אליהם הם חשופים", "העובדים מבינים את הסיכונים אליהם הם חשופים במהלך עבודתם."],
    ["קיום משאבים", "האם המשאבים המוקצים ליישום תוכנית הבטיחות אכן מיושמים?"],
    ["אירועים חריגים באתר העבודה מהביקור האחרון", "יש לפרט כל אירוע חריג"],
    ["הפסקת עבודה באתר מהביקור האחרון", "האם ממונה הבטיחות / מנהל עבודה / מנהל אתר הפסיק או הורה על הפסקת עבודה?"],
    ["תוכניות הנדסיות", "האם קיימים באתר תוכניות הנדסיות כמתחייב בתקנות?"],
    ["מפקח עבודה", 'האם היה ביקור ו/או התקבל דו"ח ו/או צו של מפקח עבודה מהסיור האחרון?'],
  ];

  const CLOSING = [
    'דו"ח "סיכום מבדק ביקור באתר" יישלח למזמין ולמבצע הבנייה, עד 48 שעות מהביקור באתר.',
    'באיתור סיכון "בלתי קביל", על בקר הבטיחות לעדכן מיידית (בטלפון + בהודעת וואטסאפ + בדו"ח) את: המזמין, מבצע הבנייה, מנהל הפרויקט, מנהל העבודה וממונה הבטיחות.',
  ];

  /** Who signs besides the inspector, in the form's order, and where each name is kept. */
  const SIGNERS = [
    { role: "מנהל עבודה", key: "workManager" },
    { role: "מנהל פרויקט", key: "projectManager" },
    { role: "ממונה בטיחות", key: "safetyOfficer" },
    { role: "מבצע הבנייה", key: "contractor" },
  ];

  // ── Small helpers ──────────────────────────────────────────────────────────
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const fmtDate = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || "";
  };
  const tick = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const ICON = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    hat: '<svg viewBox="0 0 64 64" fill="currentColor"><path d="M10 44a22 22 0 0144 0z"/><rect x="6" y="44" width="52" height="7" rx="3.5"/><rect x="29" y="18" width="6" height="16" rx="3" fill="#fff" opacity=".55"/></svg>',
  };

  // ── Storage: IndexedDB, with memory as a last resort ──────────────────────
  const mem = { reports: new Map(), kv: new Map() };
  let dbp = null;
  function openDb() {
    if (dbp) return dbp;
    dbp = new Promise((resolve) => {
      try {
        const req = indexedDB.open("bakar", 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore("reports", { keyPath: "id" });
          req.result.createObjectStore("kv");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await openDb();
    if (!db) return fn(null);
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      const req = fn(s);
      t.oncomplete = () => resolve(req && "result" in req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  const store = {
    all: async () => (await openDb()) ? tx("reports", "readonly", (s) => s.getAll()) : [...mem.reports.values()],
    get: async (id) => (await openDb()) ? tx("reports", "readonly", (s) => s.get(id)) : mem.reports.get(id),
    put: async (r) => (await openDb()) ? tx("reports", "readwrite", (s) => s.put(r)) : void mem.reports.set(r.id, r),
    del: async (id) => (await openDb()) ? tx("reports", "readwrite", (s) => s.delete(id)) : void mem.reports.delete(id),
    kget: async (k) => (await openDb()) ? tx("kv", "readonly", (s) => s.get(k)) : mem.kv.get(k),
    kset: async (k, v) => (await openDb()) ? tx("kv", "readwrite", (s) => s.put(v, k)) : void mem.kv.set(k, v),
  };

  // ── Reports ────────────────────────────────────────────────────────────────
  const newItem = (topic, title, extra = false) => ({ id: uid(), topic, title, extra, status: "", notes: "", photos: [] });

  async function settings() {
    return (await store.kget("settings")) || { inspector: "", logo: "" };
  }

  async function createReport(from) {
    const s = await settings();
    const r = {
      id: uid(), created: Date.now(), updated: Date.now(), date: today(),
      site: "", inspector: s.inspector || "", client: "", contractor: "", workManager: "",
      projectManager: "", safetyOfficer: "", logo: s.logo || "",
      items: CHECKLIST.map(([t, l]) => newItem(t, l)), sigs: {},
    };
    // A follow-up visit to the same site: the people, not the findings.
    if (from) {
      for (const k of ["site", "inspector", "client", "contractor", "workManager", "projectManager", "safetyOfficer", "logo"]) r[k] = from[k] || r[k];
    }
    await store.put(r);
    try { navigator.storage?.persist?.(); } catch {}
    return r;
  }

  const fixed = (r) => r.items.filter((i) => !i.extra);
  const counts = (r) => {
    const f = fixed(r);
    return { done: f.filter((i) => i.status).length, total: f.length, bad: r.items.filter((i) => i.status === "bad").length };
  };

  /** The form's rows grouped by topic, in order; a topic that recurs apart stays two groups. */
  function groups(items) {
    const out = [];
    for (const it of items) {
      if (it.extra) continue;
      const last = out[out.length - 1];
      if (last && last.topic === it.topic) last.items.push(it);
      else out.push({ topic: it.topic, items: [it] });
    }
    return out;
  }

  // ── Current report and saving ──────────────────────────────────────────────
  let cur = null;
  let saveTimer = 0;
  function save(now) {
    if (!cur) return;
    clearTimeout(saveTimer);
    const r = cur;
    const run = () => { r.updated = Date.now(); store.put(r).catch(() => toast("השמירה נכשלה — ייתכן שאין מקום בטלפון")); };
    if (now) run(); else saveTimer = setTimeout(run, 350);
  }
  addEventListener("pagehide", () => save(true));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(true); });

  // ── UI: toast, sheets, busy ────────────────────────────────────────────────
  let toastTimer = 0;
  function toast(msg, action) {
    $(".toast")?.remove();
    clearTimeout(toastTimer);
    const t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.textContent = msg;
    if (action) {
      const b = document.createElement("button");
      b.textContent = action.label;
      b.style.cssText = "margin-inline-start:14px;border:0;background:none;color:#fca5a5;font-weight:800;padding:6px";
      b.onclick = () => { t.remove(); action.run(); };
      t.append(b);
    }
    document.body.append(t);
    toastTimer = setTimeout(() => t.remove(), action ? 6000 : 3000);
  }

  function sheet(html, onMount) {
    const el = document.createElement("div");
    el.className = "sheet";
    el.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => el.remove();
    el.addEventListener("click", (e) => { if (e.target === el) close(); });
    document.body.append(el);
    onMount?.(el, close);
    return close;
  }

  function confirmSheet(title, text, okLabel) {
    return new Promise((resolve) => {
      sheet(`<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}
        <div class="acts"><button class="btn red" data-y>${esc(okLabel)}</button><button class="btn" data-n>ביטול</button></div>`,
      (el, close) => {
        $("[data-y]", el).onclick = () => { close(); resolve(true); };
        $("[data-n]", el).onclick = () => { close(); resolve(false); };
        el.addEventListener("click", (e) => { if (e.target === el) resolve(false); });
      });
    });
  }

  function busy(text) {
    const el = document.createElement("div");
    el.className = "busy";
    el.innerHTML = `<div class="spin"></div><div class="msg"></div>`;
    $(".msg", el).textContent = text;
    document.body.append(el);
    return { set: (t) => { $(".msg", el).textContent = t; }, done: () => el.remove() };
  }

  // ── Images ─────────────────────────────────────────────────────────────────
  function loadImg(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  }
  /** A photo the size a printed report needs, as JPEG, so dozens fit on a phone. */
  async function shrink(file, max = 1600, keepPng = false) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImg(url);
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      const g = c.getContext("2d");
      const png = keepPng && file.type === "image/png";
      if (!png) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      return png ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.82);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ── Routing ────────────────────────────────────────────────────────────────
  const app = $("#app");
  async function route() {
    const m = /^#r-(.+)$/.exec(location.hash);
    if (m) {
      const r = cur?.id === m[1] ? cur : await store.get(m[1]);
      if (r) return renderEditor(r);
      history.replaceState(null, "", location.pathname);
    }
    save(true);
    cur = null;
    renderList();
  }
  addEventListener("hashchange", route);

  // ── List ───────────────────────────────────────────────────────────────────
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let installEvt = null;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (!cur) renderList(); });

  async function renderList() {
    document.title = "בקר בטיחות";
    const reports = (await store.all()).sort((a, b) => b.updated - a.updated);
    const card = (r) => {
      const c = counts(r);
      return `<li class="card">
        <button class="open" data-open="${esc(r.id)}">
          <strong>${esc(r.site.trim() || "ללא שם אתר")}</strong>
          <span class="meta">${esc(fmtDate(r.date))} · נבדקו ${c.done} מתוך ${c.total}${c.bad ? ` · <span class="bad">${c.bad} לא תקין</span>` : ""}</span>
        </button>
        <button class="more" data-more="${esc(r.id)}" aria-label="אפשרויות לדוח">${ICON.dots}</button>
      </li>`;
    };
    app.innerHTML = `
      <header class="bar"><h1>בקר בטיחות</h1></header>
      <main>
        <button class="new" data-act="new">${ICON.plus}דוח חדש</button>
        ${isIOS && !standalone ? `<p class="hint"><b>כדאי להוסיף למסך הבית:</b> בספארי לחצו על כפתור השיתוף ← "הוספה למסך הבית", ומאז פתחו רק מהאייקון. הדוחות נשמרים בטלפון, במקום שממנו פותחים.</p>` : ""}
        ${installEvt && !standalone ? `<p class="hint"><b>אפשר להתקין כאפליקציה.</b> <button class="link" data-act="install">התקנה</button></p>` : ""}
        ${reports.length ? `<ul class="list">${reports.map(card).join("")}</ul>` :
          `<div class="empty">${ICON.hat}<p>עוד אין דוחות. "דוח חדש" פותח את טופס הבקר עם כל הנושאים.</p></div>`}
        <div class="foot">
          <button class="link" data-act="me">הפרטים שלי</button>
          <button class="link" data-act="backup">גיבוי הדוחות</button>
          <label class="link" style="position:relative;overflow:hidden">שחזור מגיבוי<input type="file" accept="application/json,.json" data-restore style="position:absolute;inset:0;opacity:0"></label>
        </div>
      </main>`;
  }

  async function openMenu(id) {
    const r = await store.get(id);
    if (!r) return;
    sheet(`<h3>${esc(r.site || "ללא שם אתר")}</h3><p>${esc(fmtDate(r.date))}</p>
      <div class="menu">
        <button data-m="open">פתח</button>
        <button data-m="again">ביקור חוזר באותו אתר</button>
        <button data-m="del" class="danger">מחק</button>
      </div>`, (el, close) => {
      el.addEventListener("click", async (e) => {
        const m = e.target.closest("[data-m]")?.dataset.m;
        if (!m) return;
        close();
        if (m === "open") location.hash = `r-${id}`;
        if (m === "again") {
          const n = await createReport(r);
          location.hash = `r-${n.id}`;
          toast("נפתח דוח חדש עם פרטי האתר והאנשים");
        }
        if (m === "del" && await confirmSheet("למחוק את הדוח?", `${r.site || "ללא שם אתר"} · ${fmtDate(r.date)}`, "מחק")) {
          await store.del(id);
          renderList();
          toast("הדוח נמחק", { label: "בטל", run: async () => { await store.put(r); renderList(); } });
        }
      });
    });
  }

  function mySettings() {
    settings().then((s) => {
      let logo = s.logo || "";
      sheet(`<h3>הפרטים שלי</h3><p>נכנסים לכל דוח חדש. אפשר לשנות אותם בתוך כל דוח.</p>
        <label class="f"><span>שם הבודק</span><input type="text" id="meName" value="${esc(s.inspector)}" autocomplete="name"></label>
        <div class="f"><span>לוגו בראש הדוח</span><div class="logo" id="meLogo"></div></div>
        <div class="acts"><button class="btn dark" data-ok>שמור</button><button class="btn" data-n>ביטול</button></div>`,
      (el, close) => {
        const paint = () => {
          $("#meLogo", el).innerHTML = `${logo ? `<img src="${esc(logo)}" alt="לוגו">` : ""}
            <label class="btn">${logo ? "החלף" : "בחר תמונה"}<input type="file" accept="image/*"></label>
            ${logo ? `<button class="btn" data-rm>הסר</button>` : ""}`;
        };
        paint();
        el.addEventListener("change", async (e) => {
          const f = e.target.files?.[0];
          if (f) { logo = await shrink(f, 600, true); paint(); }
        });
        el.addEventListener("click", async (e) => {
          if (e.target.closest("[data-rm]")) { logo = ""; paint(); }
          if (e.target.closest("[data-n]")) close();
          if (e.target.closest("[data-ok]")) {
            await store.kset("settings", { inspector: $("#meName", el).value.trim(), logo });
            close();
            toast("נשמר");
          }
        });
      });
    });
  }

  async function backup() {
    const data = { app: "bakar", version: 1, saved: new Date().toISOString(), settings: await settings(), reports: await store.all() };
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    await deliver(blob, `גיבוי-בקר-בטיחות-${today()}.json`, "application/json");
  }

  async function restore(file) {
    try {
      const data = JSON.parse(await file.text());
      if (data?.app !== "bakar" || !Array.isArray(data.reports)) throw new Error("bad");
      if (!await confirmSheet("לשחזר מהגיבוי?", `${data.reports.length} דוחות. דוח שכבר קיים בטלפון יוחלף בגרסה שבגיבוי.`, "שחזר")) return;
      for (const r of data.reports) if (r && r.id && Array.isArray(r.items)) await store.put(r);
      if (data.settings && !(await store.kget("settings"))) await store.kset("settings", data.settings);
      renderList();
      toast("השחזור הושלם");
    } catch {
      toast("זה לא קובץ גיבוי של בקר בטיחות");
    }
  }

  // ── Editor ─────────────────────────────────────────────────────────────────
  function photosHtml(it) {
    return `${it.photos.map((p, i) => `<div class="ph"><img src="${esc(p)}" alt="תמונה ${i + 1}"><button data-rmph="${esc(it.id)}" data-i="${i}" aria-label="מחק תמונה">${ICON.x}</button></div>`).join("")}
      <label class="add">${ICON.cam}תמונה<input type="file" accept="image/*" multiple data-addph="${esc(it.id)}" aria-label="הוסף תמונה"></label>`;
  }

  function rowHtml(it) {
    const pressed = (s) => (it.status === s ? "true" : "false");
    return `<div class="row" data-row="${esc(it.id)}">
      ${it.extra
        ? `<div class="tx"><input type="text" data-title="${esc(it.id)}" value="${esc(it.title)}" placeholder="נושא"><button class="del" data-rmx="${esc(it.id)}" aria-label="מחק נושא">${ICON.trash}</button></div>`
        : `<p class="t">${esc(it.title)}</p>`}
      <div class="seg" role="group" aria-label="מצב">
        <button class="ok" data-st="ok" data-id="${esc(it.id)}" aria-pressed="${pressed("ok")}">${STATUS.ok}</button>
        <button class="bad" data-st="bad" data-id="${esc(it.id)}" aria-pressed="${pressed("bad")}">${STATUS.bad}</button>
      </div>
      <textarea data-notes="${esc(it.id)}" rows="1" placeholder="ממצאים">${esc(it.notes)}</textarea>
      <div class="photos" data-photos="${esc(it.id)}">${photosHtml(it)}</div>
    </div>`;
  }

  function sigsHtml(r) {
    const rows = [{ role: "הבודק", key: "inspector", sig: "inspector" }, ...SIGNERS.map((s) => ({ ...s, sig: s.role }))];
    return rows.map((x) => `<div class="sig"><span class="f"><span>${esc(x.role)}</span></span>
      <div class="tx"><input type="text" data-f="${x.key}" value="${esc(r[x.key])}" placeholder="שם">
      <button class="sigbtn" data-sign="${esc(x.sig)}" aria-label="חתימת ${esc(x.role)}">${r.sigs[x.sig] ? `<img src="${esc(r.sigs[x.sig])}" alt="">` : "חתום"}</button></div></div>`).join("");
  }

  function logoHtml(r) {
    return `${r.logo ? `<img src="${esc(r.logo)}" alt="לוגו">` : ""}
      <label class="btn">${r.logo ? "החלף" : "בחר תמונה"}<input type="file" accept="image/*" data-logo></label>
      ${r.logo ? `<button class="btn" data-act="rmlogo">הסר</button>` : ""}`;
  }

  function renderEditor(r) {
    cur = r;
    const field = (label, key, ac = "off") => `<label class="f"><span>${label}</span><input type="text" data-f="${key}" value="${esc(r[key])}" autocomplete="${ac}"></label>`;
    const extras = r.items.filter((i) => i.extra);
    app.innerHTML = `
      <header class="bar">
        <button class="ic" data-act="back" aria-label="חזרה לרשימה">${ICON.back}</button>
        <h1 id="ttl"></h1>
        <button class="go" data-act="pdf">PDF</button>
        <div class="progress"><i id="prog"></i></div>
      </header>
      <main>
        <section class="sec"><h2>פרטי הבדיקה</h2><div class="body">
          <label class="f"><span>האתר</span><input type="text" data-f="site" value="${esc(r.site)}" placeholder="שם הפרויקט / כתובת" autocomplete="off"></label>
          <div class="two">
            <label class="f"><span>תאריך הבדיקה</span><input type="date" data-f="date" value="${esc(r.date)}"></label>
            ${field("שם הבודק", "inspector", "name")}
          </div>
          ${field("שם היזם", "client", "organization")}
          <div class="two">${field("שם הקבלן", "contractor")}${field("שם מנהל העבודה", "workManager")}</div>
        </div></section>
        ${groups(r.items).map((g) => `<section class="sec"><h2>${esc(g.topic)}</h2><div class="body">${g.items.map(rowHtml).join("")}</div></section>`).join("")}
        <section class="sec"><h2>${EXTRA_TOPIC}</h2><div class="body" id="extras">
          ${extras.map(rowHtml).join("")}
          <button class="plus" data-act="addx">+ הוסף נושא</button>
        </div></section>
        <section class="sec"><h2>הערות הטופס</h2><div class="body"><ul class="notes">${CLOSING.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div></section>
        <section class="sec"><h2>חתימות</h2><div class="body" id="sigs">${sigsHtml(r)}</div></section>
        <section class="sec"><h2>לוגו בראש הדוח</h2><div class="body"><div class="logo" id="logo">${logoHtml(r)}</div></div></section>
        <button class="big" data-act="pdf">הפק PDF ושתף</button>
      </main>`;
    $$("textarea", app).forEach(grow);
    paintHead();
    scrollTo(0, 0);
  }

  function paintHead() {
    if (!cur) return;
    $("#ttl").textContent = cur.site.trim() || "דוח חדש";
    document.title = `${cur.site.trim() || "דוח חדש"} · בקר בטיחות`;
    const c = counts(cur);
    $("#prog").style.width = `${c.total ? (c.done / c.total) * 100 : 0}%`;
  }

  function grow(t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; }
  const item = (id) => cur?.items.find((i) => i.id === id);
  const repaintPhotos = (it) => { const el = $(`[data-photos="${CSS.escape(it.id)}"]`); if (el) el.innerHTML = photosHtml(it); };

  // ── Events ─────────────────────────────────────────────────────────────────
  app.addEventListener("input", (e) => {
    const t = e.target;
    if (t.tagName === "TEXTAREA") grow(t);
    if (!cur) return;
    if (t.dataset.f) {
      cur[t.dataset.f] = t.value;
      // The same name is asked twice (details and signatures): keep both in step.
      $$(`[data-f="${t.dataset.f}"]`).forEach((o) => { if (o !== t) o.value = t.value; });
      paintHead();
    } else if (t.dataset.notes) item(t.dataset.notes).notes = t.value;
    else if (t.dataset.title) item(t.dataset.title).title = t.value;
    else return;
    save();
  });

  app.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.dataset.restore !== undefined && t.files?.[0]) { await restore(t.files[0]); t.value = ""; return; }
    if (!cur) return;
    if (t.dataset.addph && t.files?.length) {
      const it = item(t.dataset.addph);
      const files = [...t.files];
      t.value = "";
      const b = busy("מוסיף תמונות…");
      try {
        for (const f of files) { try { it.photos.push(await shrink(f)); } catch { toast("תמונה אחת לא נקראה"); } }
      } finally { b.done(); }
      repaintPhotos(it);
      save(true);
    }
    if (t.dataset.logo !== undefined && t.files?.[0]) {
      cur.logo = await shrink(t.files[0], 600, true);
      $("#logo").innerHTML = logoHtml(cur);
      save(true);
    }
  });

  app.addEventListener("click", async (e) => {
    const b = e.target.closest("button,[data-open]");
    if (!b) return;
    const d = b.dataset;
    if (d.open) { location.hash = `r-${d.open}`; return; }
    if (d.more) return openMenu(d.more);
    if (d.act === "new") { const r = await createReport(); location.hash = `r-${r.id}`; return; }
    if (d.act === "me") return mySettings();
    if (d.act === "backup") return backup();
    if (d.act === "install") { installEvt?.prompt(); installEvt = null; return; }
    if (!cur) return;
    if (d.act === "back") { save(true); location.hash = ""; return; }
    if (d.act === "pdf") { save(true); return makePdf(cur); }
    if (d.st) {
      const it = item(d.id);
      it.status = it.status === d.st ? "" : d.st;
      $$(`[data-id="${CSS.escape(it.id)}"]`).forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.st === it.status)));
      paintHead();
      save();
      return;
    }
    if (d.rmph) {
      const it = item(d.rmph);
      const i = Number(d.i);
      const [gone] = it.photos.splice(i, 1);
      repaintPhotos(it);
      save(true);
      toast("התמונה נמחקה", { label: "בטל", run: () => { it.photos.splice(i, 0, gone); repaintPhotos(it); save(true); } });
      return;
    }
    if (d.act === "addx") {
      const it = newItem(EXTRA_TOPIC, "", true);
      cur.items.push(it);
      b.insertAdjacentHTML("beforebegin", rowHtml(it));
      $(`[data-title="${CSS.escape(it.id)}"]`)?.focus();
      save();
      return;
    }
    if (d.rmx) {
      const it = item(d.rmx);
      if ((it.title || it.notes || it.photos.length) && !await confirmSheet("למחוק את הנושא?", it.title || "", "מחק")) return;
      cur.items = cur.items.filter((x) => x !== it);
      $(`[data-row="${CSS.escape(it.id)}"]`)?.remove();
      save(true);
      return;
    }
    if (d.act === "rmlogo") { cur.logo = ""; $("#logo").innerHTML = logoHtml(cur); save(true); return; }
    if (d.sign) return signPad(d.sign);
  });

  // ── Signature pad ──────────────────────────────────────────────────────────
  function signPad(key) {
    const r = cur;
    const who = key === "inspector" ? "הבודק" : key;
    sheet(`<h3>חתימת ${esc(who)}</h3><canvas id="pad" aria-label="משטח חתימה"></canvas>
      <div class="acts"><button class="btn dark" data-ok>שמור</button><button class="btn" data-clear>נקה</button>${r.sigs[key] ? `<button class="btn" data-del>מחק חתימה</button>` : ""}<button class="btn" data-n>ביטול</button></div>`,
    (el, close) => {
      const c = $("#pad", el);
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
      const g = c.getContext("2d");
      g.scale(dpr, dpr);
      g.lineWidth = 2.6; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "#0b2a8a";
      let drawing = false, ink = false, last = null;
      const pt = (ev) => { const b = c.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
      c.onpointerdown = (ev) => { drawing = true; last = pt(ev); c.setPointerCapture(ev.pointerId); g.beginPath(); g.arc(last[0], last[1], 1.2, 0, 7); g.fillStyle = g.strokeStyle; g.fill(); ink = true; };
      c.onpointermove = (ev) => {
        if (!drawing) return;
        const p = pt(ev);
        g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
        last = p; ink = true;
      };
      c.onpointerup = c.onpointercancel = () => { drawing = false; };
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-clear]")) { g.clearRect(0, 0, c.width, c.height); ink = false; }
        if (e.target.closest("[data-n]")) close();
        if (e.target.closest("[data-del]")) { delete r.sigs[key]; done(); }
        if (e.target.closest("[data-ok]")) {
          if (!ink) return toast("לא נחתם");
          r.sigs[key] = trimmed(c);
          done();
        }
      });
      function done() {
        close();
        if (cur === r) $("#sigs").innerHTML = sigsHtml(r);
        save(true);
      }
    });
  }

  /** The drawn part of the pad only, so the signature sits on its line at any size. */
  function trimmed(c) {
    const g = c.getContext("2d");
    const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return c.toDataURL("image/png");
    const pad = 6;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
    const o = document.createElement("canvas");
    o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
    o.getContext("2d").drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    return o.toDataURL("image/png");
  }

  // ── The printed form ───────────────────────────────────────────────────────
  // Built as the main app prints it. [data-nb] marks what must not be cut
  // between two pages.
  function printHtml(r) {
    const ink = "#0f172a", rule = "1px solid #94a3b8";
    const cols = "220px 78px 1fr";
    const td = "padding:8px 10px;line-height:1.55;overflow-wrap:anywhere;";
    const txt = "white-space:pre-wrap;unicode-bidi:plaintext";
    const detail = (label, value) => `<div style="padding:7px 12px;border-top:${rule};font-size:13.5px;line-height:1.6"><span style="font-weight:700">${esc(label)}: </span><span style="unicode-bidi:plaintext">${esc(value)}</span></div>`;
    const splittable = (it) => it.photos.length >= 3;
    const line = (it) => {
      const n = it.photos.length;
      const notes = it.notes.trim();
      return `<div ${splittable(it) ? "" : "data-nb"} style="display:grid;grid-template-columns:${cols};border-top:${rule}">
        <div style="${td}border-left:${rule}"><div data-nb style="${txt}">${esc(it.title)}</div></div>
        <div style="${td}border-left:${rule};text-align:center;font-weight:800;color:${it.status === "bad" ? "#b91c1c" : "#15803d"}">${it.status ? `<div data-nb>${STATUS[it.status]}</div>` : ""}</div>
        <div style="${td}">
          ${notes ? `<div data-nb style="${txt};margin-bottom:${n ? 8 : 0}px">${esc(notes)}</div>` : ""}
          ${n ? `<div style="display:flex;flex-wrap:wrap;gap:8px">${it.photos.map((p) => `<div data-nb style="width:${n === 1 ? "100%" : "calc(50% - 4px)"};display:flex;justify-content:center"><img src="${esc(p)}" style="max-width:100%;max-height:${n === 1 ? 300 : 220}px;width:auto;height:auto;display:block;border-radius:4px;border:1px solid #e2e8f0"></div>`).join("")}</div>` : ""}
        </div>
      </div>`;
    };
    const group = (topic, items) => {
      const head = `<div style="padding:6px 10px;border-top:${rule};background:#f1f5f9;font-weight:800;font-size:13.5px">${esc(topic)}</div>`;
      return splittable(items[0])
        ? `<div data-nb>${head}</div>${items.map(line).join("")}`
        : `<div data-nb>${head}${line(items[0])}</div>${items.slice(1).map(line).join("")}`;
    };
    const extras = r.items.filter((i) => i.extra && (i.title.trim() || i.notes.trim() || i.photos.length));
    const date = fmtDate(r.date);
    const sigLine = "border-bottom:1px solid " + ink + ";padding-bottom:2px;min-height:20px";
    const hint = sigLine + ";color:#94a3b8;font-size:11px";

    return `<div id="doc" dir="rtl" lang="he" style="width:794px;background:#fff;color:${ink};font-family:Heebo,Arial,sans-serif">
      <section style="padding:0 48px 4px">
        <div data-nb style="display:flex;align-items:center;justify-content:space-between;gap:24px;padding-bottom:14px;border-bottom:2px solid ${ink}">
          <div>
            <h1 style="margin:0;font-size:30px;font-weight:800;line-height:1.2">${TITLE}</h1>
            <div style="margin-top:8px;font-size:15px;font-weight:700;line-height:1.5">${esc(SUBTITLE)}</div>
            <div style="margin-top:6px;font-size:12.5px;color:#334155">${esc(NOTE)}</div>
          </div>
          ${r.logo ? `<img src="${esc(r.logo)}" style="max-height:90px;max-width:190px;width:auto;height:auto;display:block;flex-shrink:0">` : ""}
        </div>
        <div data-nb style="margin-top:22px;display:grid;grid-template-columns:1fr 1fr;border:${rule};border-top:none">
          <div style="grid-column:1/-1">${detail("האתר", r.site)}</div>
          <div style="border-left:${rule}">${detail("שם הבודק", r.inspector)}</div>
          ${detail("תאריך הבדיקה", date)}
          <div style="border-left:${rule}">${detail("שם היזם", r.client)}</div>
          ${detail("שם הקבלן", r.contractor)}
          <div style="grid-column:1/-1">${detail("שם מנהל העבודה", r.workManager)}</div>
        </div>
        <div id="tbl" style="margin-top:22px;border:${rule};border-top:none;font-size:12.5px">
          <div data-nb style="display:grid;grid-template-columns:${cols};border-top:${rule};background:${ink};color:#fff;font-weight:800;font-size:13px">
            <div style="padding:8px 10px;border-left:1px solid #ffffff55">תת נושא</div>
            <div style="padding:8px 4px;border-left:1px solid #ffffff55;text-align:center">מצב</div>
            <div style="padding:8px 10px">ממצאים ותמונות</div>
          </div>
          ${groups(r.items).map((g) => group(g.topic, g.items)).join("")}
          ${extras.length ? group(EXTRA_TOPIC, extras) : ""}
        </div>
        <div data-nb style="margin-top:24px;font-size:13px;line-height:1.7">
          ${CLOSING.map((n, i) => `<div style="display:flex;gap:8px;margin-top:${i ? 6 : 0}px"><span style="font-weight:800">•</span><span>${esc(n)}</span></div>`).join("")}
        </div>
        <div data-nb style="margin-top:30px;font-size:13.5px">
          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:26px">
            <div style="text-align:center;min-width:220px">
              ${r.sigs.inspector ? `<img src="${esc(r.sigs.inspector)}" style="max-height:80px;max-width:220px;height:auto;display:block;margin:0 auto">` : `<div style="height:50px"></div>`}
              <div style="border-top:1px solid ${ink};margin-top:4px;padding-top:4px;color:#334155">חתימת הבודק${r.inspector.trim() ? ` — ${esc(r.inspector.trim())}` : ""}</div>
            </div>
            <div style="color:#334155;padding-bottom:4px"><span style="font-weight:700">תאריך: </span>${esc(date)}</div>
          </div>
          ${SIGNERS.map(({ role, key }) => {
            const who = (r[key] || "").trim();
            const sig = r.sigs[role];
            return `<div style="display:grid;grid-template-columns:130px 1fr 1fr;gap:16px;align-items:end;margin-top:18px">
              <span style="font-weight:700">${esc(role)}</span>
              ${who ? `<span style="${sigLine}">${esc(who)}</span>` : `<span style="${hint}">שם</span>`}
              ${sig ? `<span style="${sigLine};display:flex;justify-content:center"><img src="${esc(sig)}" style="max-height:48px;max-width:200px;height:auto;width:auto;display:block"></span>` : `<span style="${hint}">חתימה</span>`}
            </div>`;
          }).join("")}
        </div>
      </section>
    </div>`;
  }

  // ── Pages ──────────────────────────────────────────────────────────────────
  // A4 at the form's 794px width: 1123px a page, less a top margin and a
  // band at the foot for the page number.
  const PAGE_PX = 1123, TOP_PX = 40, FOOT_PX = 50, BODY_PX = PAGE_PX - TOP_PX - FOOT_PX;

  /** Where pages end: as low as fits, but never through a block that must stay whole. */
  function slices(height, cards) {
    const out = [];
    let cursor = 0;
    while (cursor < height) {
      let end = Math.min(cursor + BODY_PX, height);
      for (let guard = 0; guard <= cards.length; guard++) {
        const hit = cards.find((c) => c.top < end - 0.5 && c.bottom > end + 0.5);
        if (!hit) break;
        end = hit.top;
      }
      if (end <= cursor + 1) end = Math.min(cursor + BODY_PX, height); // a block taller than a page is cut
      end = Math.max(cursor + 1, Math.round(end));
      out.push({ top: cursor, height: end - cursor });
      cursor = end;
    }
    return out;
  }

  async function makePdf(r) {
    if (!window.jspdf || !window.html2canvas) return toast("רכיב ה-PDF עוד נטען, נסו שוב בעוד רגע");
    const b = busy("מכין את הדוח…");
    const box = $("#print");
    try {
      box.innerHTML = printHtml(r);
      const doc = $("#doc", box);
      await document.fonts?.ready;
      await Promise.all($$("img", doc).map((i) => (i.complete ? 0 : new Promise((res) => { i.onload = i.onerror = res; }))));
      await tick();

      const height = Math.ceil(doc.scrollHeight);
      const top0 = doc.getBoundingClientRect().top;
      const cards = $$("[data-nb]", doc).map((el) => { const q = el.getBoundingClientRect(); return { top: q.top - top0, bottom: q.bottom - top0 }; });
      const cuts = slices(height, cards);
      const tq = $("#tbl", doc).getBoundingClientRect();
      const tbl = { top: tq.top - top0, bottom: tq.bottom - top0, left: tq.left - doc.getBoundingClientRect().left, right: tq.right - doc.getBoundingClientRect().left };

      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
      const mm = 210 / 794;
      const pages = [];
      for (let i = 0; i < cuts.length; i++) {
        b.set(`מפיק עמוד ${i + 1} מתוך ${cuts.length}…`);
        box.style.height = `${cuts[i].height}px`;
        box.style.overflow = "hidden";
        doc.style.marginTop = `-${cuts[i].top}px`;
        await tick();
        const canvas = await window.html2canvas(box, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false, windowWidth: 794, width: 794, height: cuts[i].height });
        const img = canvas.toDataURL("image/jpeg", 0.9);
        if (i) pdf.addPage("a4", "portrait");
        pdf.addImage(img, "JPEG", 0, TOP_PX * mm, 210, cuts[i].height * mm, undefined, "FAST");
        // A page that ends inside the table closes it with a rule of its own.
        const end = cuts[i].top + cuts[i].height;
        if (end > tbl.top + 1 && end < tbl.bottom - 1) {
          pdf.setDrawColor(148, 163, 184);
          pdf.setLineWidth(0.26);
          pdf.line(tbl.left * mm, (TOP_PX + cuts[i].height) * mm, tbl.right * mm, (TOP_PX + cuts[i].height) * mm);
        }
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text(`${i + 1} / ${cuts.length}`, 105, 297 - 8, { align: "center" });
        pages.push(img);
        canvas.width = canvas.height = 0;
      }
      const name = `בקר-בטיחות-${(r.site.trim() || "דוח").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 60)}-${fmtDate(r.date).replace(/\//g, ".")}.pdf`;
      b.done();
      preview(pdf.output("blob"), name, pages);
    } catch (err) {
      console.error(err);
      b.done();
      toast("הפקת ה-PDF נכשלה. נסו שוב, או עם פחות תמונות.");
    } finally {
      box.innerHTML = "";
      box.style.height = "";
      box.style.overflow = "";
    }
  }

  function preview(blob, name, pages) {
    sheet(`<h3>הדוח מוכן</h3><p>${pages.length} עמודים. בדקו אותו כאן לפני השליחה.</p>
      <div class="acts"><button class="btn red" data-share>שתף</button><button class="btn" data-dl>שמור קובץ</button><button class="btn" data-n>סגור</button></div>
      <div class="pages">${pages.map((p, i) => `<img src="${esc(p)}" alt="עמוד ${i + 1}">`).join("")}</div>`,
    (el, close) => {
      if (!(navigator.canShare && navigator.canShare({ files: [new File([blob], name, { type: "application/pdf" })] }))) $("[data-share]", el).hidden = true;
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-share]")) share(blob, name, "application/pdf");
        if (e.target.closest("[data-dl]")) download(blob, name);
        if (e.target.closest("[data-n]")) close();
      });
    });
  }

  async function share(blob, name, type) {
    try {
      await navigator.share({ files: [new File([blob], name, { type })], title: name });
    } catch (err) {
      if (err?.name !== "AbortError") download(blob, name);
    }
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }

  /** Hand a file over: the share sheet on a phone, a download elsewhere. */
  async function deliver(blob, name, type) {
    const f = new File([blob], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      sheet(`<h3>קובץ הגיבוי מוכן</h3><p>שמרו אותו במקום בטוח (מייל לעצמכם, Drive). "שחזור מגיבוי" מחזיר ממנו את כל הדוחות.</p><div class="acts"><button class="btn red" data-s>שתף</button><button class="btn" data-d>שמור קובץ</button></div>`, (el, close) => {
        $("[data-s]", el).onclick = () => { close(); share(blob, name, type); };
        $("[data-d]", el).onclick = () => { close(); download(blob, name); };
      });
    } else download(blob, name);
  }

  // ── Start ──────────────────────────────────────────────────────────────────
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  route();
})();
