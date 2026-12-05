/* English B2 platform helpers: progress for the course map + textbook audio from the learner's own computer.
   Audio files are never uploaded: the learner picks the folder with the Student's Book MP3s once,
   and the players on the page get local blob URLs. */
(function(){
  const PKEY = "efb2-progress";
  function readP(){ try{ return JSON.parse(localStorage.getItem(PKEY)) || {}; }catch(e){ return {}; } }
  function writeP(p){ try{ localStorage.setItem(PKEY, JSON.stringify(p)); }catch(e){} }
  function today(){ const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }

  /* ---------- progress ---------- */
  window.EFP = {
    report(id, done, total, page){
      const p = readP();
      p[id] = { done: done, total: total, page: page, last: today(), ts: Date.now() };
      p._last = id;
      writeP(p);
    },
    all: readP
  };

  /* ---------- audio ---------- */
  const players = () => [...document.querySelectorAll("audio[data-track]")];
  if (!document.querySelector("audio[data-track]")) {
    document.addEventListener("DOMContentLoaded", () => { if (players().length) initAudio(); });
  } else initAudio();

  function initAudio(){
    const css = document.createElement("style");
    css.textContent = `.efp-note{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:14px;margin:6px 0;padding:8px 12px;border-radius:10px;border:2px dashed currentColor;opacity:.9}
.efp-note button{font:inherit;font-weight:700;min-height:40px;padding:6px 14px;border-radius:10px;border:2px solid currentColor;background:transparent;color:inherit;cursor:pointer}
.efp-note.ok{border-style:solid;opacity:.75}.efp-note .miss{color:#c62828}`;
    document.head.appendChild(css);
    players().forEach(a => {
      const n = document.createElement("div");
      n.className = "efp-note";
      a.parentNode.insertBefore(n, a);
      a._note = n;
    });
    render("idle");
    restore();
  }

  let map = {}, folderName = "";
  function trackKey(name){
    const m = name.match(/student_book_(\d{1,2})-(\d{1,2})\.mp3$/i) || name.match(/(?:^|[^0-9])(\d{1,2})[-.](\d{1,2})\.mp3$/i);
    return m ? (+m[1]) + "-" + (+m[2]) : null;
  }
  function render(state){
    players().forEach(a => {
      const n = a._note; if (!n) return;
      const t = a.dataset.track.replace("-", ".");
      if (state === "ready") {
        if (map[a.dataset.track]) { n.className = "efp-note ok"; n.innerHTML = `✓ Track ${t} · папка «${esc(folderName)}»`; }
        else { n.className = "efp-note"; n.innerHTML = `<span class="miss">Трек ${t} не знайдено в папці «${esc(folderName)}».</span><button type="button" data-act="pick">Вибрати іншу папку</button>`; }
      } else if (state === "regrant") {
        n.className = "efp-note"; n.innerHTML = `Аудіо SB ${t}: <button type="button" data-act="regrant">🔊 Увімкнути аудіо (папка «${esc(folderName)}»)</button>`;
      } else {
        n.className = "efp-note"; n.innerHTML = `Аудіо SB ${t} береться з твого комп'ютера: <button type="button" data-act="pick">📂 Підключити папку з аудіо підручника</button>`;
      }
    });
  }
  function esc(s){ return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest(".efp-note button"); if (!b) return;
    if (b.dataset.act === "pick") pick();
    if (b.dataset.act === "regrant") regrant();
  });

  /* IndexedDB keeps the folder handle so next time it is one click (Chrome / Edge). */
  function idb(){ return new Promise((res, rej) => { const r = indexedDB.open("efb2-audio", 1); r.onupgradeneeded = () => r.result.createObjectStore("h"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async function saveHandle(h){ try{ const db = await idb(); db.transaction("h","readwrite").objectStore("h").put(h, "dir"); }catch(e){} }
  async function loadHandle(){ try{ const db = await idb(); return await new Promise(r => { const q = db.transaction("h").objectStore("h").get("dir"); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); }catch(e){ return null; } }

  let handle = null;
  async function restore(){
    if (!window.showDirectoryPicker) return;
    handle = await loadHandle(); if (!handle) return;
    folderName = handle.name;
    try {
      const p = await handle.queryPermission({ mode: "read" });
      if (p === "granted") await scanHandle(handle); else render("regrant");
    } catch(e) { render("idle"); }
  }
  async function regrant(){
    try { if (await handle.requestPermission({ mode: "read" }) === "granted") await scanHandle(handle); } catch(e) { pick(); }
  }
  async function pick(){
    if (window.showDirectoryPicker) {
      try { handle = await window.showDirectoryPicker({ id: "efb2-audio", mode: "read" }); folderName = handle.name; await saveHandle(handle); await scanHandle(handle); }
      catch(e) { /* cancelled */ }
      return;
    }
    const inp = document.createElement("input");
    inp.type = "file"; inp.multiple = true; inp.accept = "audio/*,.mp3";
    inp.setAttribute("webkitdirectory", ""); inp.setAttribute("directory", "");
    inp.onchange = () => { map = {}; const fs = [...inp.files]; folderName = (fs[0] && (fs[0].webkitRelativePath || "").split("/")[0]) || "вибрані файли"; fs.forEach(f => { const k = trackKey(f.name); if (k && (!map[k] || /student_book/i.test(f.name))) map[k] = f; }); apply(); };
    inp.click();
  }
  async function scanHandle(h){
    map = {};
    async function walk(dir, depth){
      for await (const [name, entry] of dir.entries()) {
        if (entry.kind === "file") { const k = trackKey(name); if (k && (!map[k] || /student_book/i.test(name))) map[k] = entry; }
        else if (depth < 2) await walk(entry, depth + 1);
      }
    }
    await walk(h, 0);
    for (const k in map) if (map[k].getFile) map[k] = await map[k].getFile();
    apply();
  }
  function apply(){
    players().forEach(a => { const f = map[a.dataset.track]; if (f) { if (a._url) URL.revokeObjectURL(a._url); a._url = URL.createObjectURL(f); a.src = a._url; } });
    render("ready");
  }
})();
