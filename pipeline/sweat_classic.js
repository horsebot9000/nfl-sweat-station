/* ---------------- Main Slate Sweat: the classic live sweat as its own page ----------------
   Type your DraftKings username and drop each contest's standings (.zip). Everything else is automatic: contest name, fee
   and full payout table (DraftKings' public contest API, read from the visitor's browser), the players (DraftKings' public
   draft group, rebuilt into the salary CSV), the lines (ESPN), the pregame slate sim, then live ESPN box scores for every
   game every 60 seconds with the rest of the slate simmed and every contest re-ranked after each pull. Classic lineups
   hide players from games that have not kicked off (LOCKED): re-drop the standings after each kickoff window. */
const SWEAT = true;
const SW = { info: new Map(), files: new Map(), dg: null, busy: false };
const SHOWDOWN_URL = 'https://horsebot9000.github.io/showdownsweat/';
// contest numbers from links or bare numbers; other numbers in a link (the ?uc= entry key) are ignored
function swIds(text) { const out = new Set();
  for (const tok of String(text || '').split(/[\s,]+/)) { if (!tok) continue;
    const m = /(?:contests?\/(?:gamecenter\/|draft\/)?|contestId=|standings-)(\d{6,12})/i.exec(tok); if (m) { out.add(m[1]); continue; }
    if (/^\d{6,12}$/.test(tok)) out.add(tok); }
  return Array.from(out); }
// DraftKings' contest API blocks other sites from reading it, but it answers JSONP, which the page loads as a script from the visitor's browser
function swJsonp(url, ms) { return new Promise((resolve, reject) => { const cb = 'swcb' + Math.random().toString(36).slice(2); const s = document.createElement('script'); let done = false;
  const end = (f, v) => { if (done) return; done = true; try { delete window[cb]; } catch (e) { window[cb] = undefined; } s.remove(); f(v); };
  window[cb] = (d) => end(resolve, d); s.onerror = () => end(reject, new Error('DraftKings did not answer')); setTimeout(() => end(reject, new Error('DraftKings timed out')), ms || 12000);
  s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb; document.head.appendChild(s); }); }
const swMoney = (s) => { const m = /\$?\s*([\d,]+(?:\.\d+)?)/.exec(String(s || '')); return m ? parseFloat(m[1].replace(/,/g, '')) : 0; };
async function swContest(cid) {
  if (SW.info.has(cid) && SW.info.get(cid).ok) return SW.info.get(cid);
  try { if (!/^\d{4,12}$/.test(String(cid))) throw new Error('bad contest number');
    const j = await swJsonp(`https://api.draftkings.com/contests/v1/contests/${cid}?format=jsonp`); const c = j && j.contestDetail; if (!c) throw new Error('contest not found');
    const tiers = (c.payoutSummary || []).map((t) => { const d = t.tierPayoutDescriptions || {}; const cash = d.Cash != null ? swMoney(d.Cash) : Object.values(d).reduce((a, v) => a + (/ticket/i.test(String(v)) ? 0 : swMoney(v)), 0); return [+t.minPosition, +t.maxPosition, cash]; }).filter((t) => t[0] > 0 && t[1] >= t[0]).sort((a, b) => a[0] - b[0]);
    const x = { ok: true, cid, name: c.name || `contest ${cid}`, fee: +c.entryFee || 0, dg: c.draftGroupId, size: +c.maximumEntries || null, entries: +c.entries || null, start: c.contestStartTime, tiers };
    SW.info.set(cid, x); ST.dkInfo = ST.dkInfo || {}; ST.dkInfo[cid] = x;
    if (tiers.length) { const p = store.get('payouts', {}) || {}; p[cid] = tiers; store.set('payouts', p); }
    return x;
  } catch (e) { const x = { ok: false, cid, err: e.message }; SW.info.set(cid, x); return x; }
}
// DraftKings draft group -> the same CSV the classic salary download gives. Each player is listed once per roster slot he
// can fill (his position, plus FLEX); the salary CSV's ID is the lowest of those
async function swPlayers(dg) {
  let j; try { const r = await fetch(`https://api.draftkings.com/draftgroups/v1/draftgroups/${dg}/draftables?format=json`, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); j = await r.json(); }
  catch (e) { j = await swJsonp(`https://api.draftkings.com/draftgroups/v1/draftgroups/${dg}/draftables?format=jsonp`); }
  const D = (j && j.draftables) || []; if (!D.length) throw new Error('DraftKings returned no players for this contest');
  const byP = new Map(); D.forEach((d) => { const k = d.playerId + '|' + d.teamAbbreviation; if (!byP.has(k)) byP.set(k, []); byP.get(k).push(d); });
  const compOf = (d) => d.competition || (d.competitions && d.competitions[0]) || {};
  const comps = new Set(D.map((d) => compOf(d).competitionId)); const cptLike = Array.from(byP.values()).some((l) => new Set(l.map((d) => d.salary)).size > 1);
  if (comps.size < 2 && cptLike) throw new Error('This is a Showdown contest. Use Showdown Sweat for single-game contests.');
  const et = (iso) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true }).formatToParts(new Date(iso)).map((x) => [x.type, x.value])); return `${p.month}/${p.day}/${p.year} ${p.hour}:${p.minute}${(p.dayPeriod || 'PM').toUpperCase()} ET`; };
  const q = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const rows = ['Position,Name + ID,Name,ID,Roster Position,Salary,Game Info,TeamAbbrev,AvgPointsPerGame,Status']; const games = new Set();
  for (const list of byP.values()) { list.sort((a, b) => a.draftableId - b.draftableId); const d = list[0]; const c = compOf(d); const gm = /([A-Z]{2,4})\s*@\s*([A-Z]{2,4})/.exec(c.name || ''); if (!gm) continue;
    games.add(gm[0]); const pos = d.position; const rp = pos === 'QB' || pos === 'DST' ? pos : pos + (list.length > 1 ? '/FLEX' : '');
    const avg = ((d.draftStatAttributes || []).find((a) => a.id === 90) || {}).value || 0; const st = d.status && d.status !== 'None' ? d.status : ''; const nm = String(d.displayName || '').trim();
    rows.push([pos, `${nm} (${d.draftableId})`, nm, d.draftableId, rp, d.salary, `${gm[1]}@${gm[2]} ${et(c.startTime)}`, d.teamAbbreviation, avg, st].map(q).join(',')); }
  return { csv: rows.join('\n'), label: `${games.size} games · DraftKings draft group ${dg}` };
}
// projected ownership (any CSV with a name column and an ownership column): fills everyone else's LOCKED late-game slots
// with real projected ownership instead of the sim's estimate, so early-window sweats are closer before the late games lock in
function swOwnership(txt, name) {
  const rows = SL.parseCSV(txt.replace(/^\uFEFF/, '')); if (!rows.length) return false; const h = rows[0].map((x) => x.trim().toLowerCase());
  const iN = h.findIndex((x) => x === 'name' || x === 'player' || x.includes('name')); let iO = h.findIndex((x) => x.includes('own') && !x.includes('cpt') && !x.includes('capt')); if (iO < 0) iO = h.findIndex((x) => x.includes('own'));
  if (iN < 0 || iO < 0) return false; const vals = [];
  for (const r of rows.slice(1)) { const nm = SL.norm(r[iN] || ''); const v = parseFloat(String(r[iO]).replace('%', '')); if (nm && !isNaN(v)) vals.push([nm, v]); }
  if (!vals.length) return false; const pctScale = vals.some(([, v]) => v > 1.5) || rows.slice(1).some((r) => /%/.test(r[iO] || ''));
  ST.own = new Map(vals.map(([nm, v]) => [nm, pctScale ? v / 100 : v])); ST.ownLabel = name; ST.cm = null;
  if (ST.players.length) applyOwnership(); return true;
}
const swOwnNote = () => { if (!ST.own || !ST.players.length) return ''; const hit = ST.players.filter((p) => p.own != null).length; return `Projected ownership from ${ST.ownLabel}: ${hit} of ${ST.players.length} players matched. Everyone else's LOCKED late-game slots are filled by it.`; };
function swStatus(t) { const el = $('#swStatus'); if (el) el.textContent = t; }
const swCids = () => new Set([...swIds($('#swLinks') ? $('#swLinks').value : ''), ...SW.files.keys()]);
async function swProcess() {
  if (SW.busy) { SW.again = true; return; } SW.busy = true;
  try {
    const ids = swCids(); if (!ids.size && !SW.csv) { swStatus('Drop your contest standings (.zip) to start.'); return; }
    if (ids.size) { swStatus('Reading contest details from DraftKings…'); await Promise.all(Array.from(ids).map(swContest)); }
    const okC = Array.from(ids).map((c) => SW.info.get(c)).filter((x) => x && x.ok); const dgs = new Set(okC.map((x) => x.dg));
    if (dgs.size > 1) { swStatus('These contests are on different slates. Main Slate Sweat follows one slate at a time: drop only the contests for one slate.'); renderSweat(); return; }
    const dg = okC.length ? okC[0].dg : null;
    if (dg && dg !== SW.dg) { swStatus('Loading the players from DraftKings…'); const pl = await swPlayers(dg); if (!loadCSV(pl.csv, pl.label)) throw new Error('Could not read the players for this slate'); SW.dg = dg; SW.csv = false; SW.ran = false; ST.lcStand = []; ST.lcSimR = null; ST.lc = null; }
    if (!ST.players.length || (!SW.dg && !SW.csv)) { renderSweat(); swStatus('Could not read the contest from DraftKings: ' + ((Array.from(SW.info.values()).find((x) => !x.ok) || {}).err || 'check the file name') + '. You can also drop this slate\'s DKSalaries.csv here.'); return; }
    if (!SW.ran) { swStatus(`Pulling the lines from ESPN for ${ST.games.length} games…`); try { await pullLines(); } catch (e) {} swStatus(`Running the pregame sim for ${ST.games.length} games (calibrated to the lines)… about a minute`); await run(); SW.ran = !!ST.res; }
    if (ST.res) document.body.classList.add('sw-ready');
    let changed = false;
    for (const [cid, f] of SW.files) { const C = (ST.lcStand || []).find((x) => x.cid === cid); if (C && C.file === f.name && C.t >= f.t) continue;
      swStatus(`Reading ${f.name}…`); await new Promise((r) => setTimeout(r, 20));
      try { const txt = await readUpload(f.file); const N = lcParseStandings(txt, f.name); if (!N) { toast(`${f.name}: not a DraftKings contest standings file`); SW.files.delete(cid); continue; }
        N.cid = cid; N.t = f.t; const cur = (ST.lcStand || []).filter((x) => x.cid !== cid); cur.push(N); ST.lcStand = cur; changed = true; } catch (e) { toast(`${f.name}: ${e.message}`); } }
    if (SW.entries && SW.entries !== SW.entriesDone) { loadEntries(SW.entries.txt, SW.entries.name); SW.entriesDone = SW.entries; changed = true; }
    if (SW.ownNew) { SW.ownNew = false; if (ST.own && ST.players.length) { applyOwnership(); (ST.lcStand || []).forEach((C) => { C.rkey = null; }); changed = true; } }
    const C0 = ST.lcStand || []; C0.forEach(lcResolve); if (changed) ST.lcSimR = null;
    renderSweat(); renderLiveClassic();
    const n = C0.length, mine = C0.reduce((a, C) => a + (C.nMine || 0), 0), myImp = C0.reduce((a, C) => a + (C.myImp || 0), 0);
    swStatus(n ? `${n} contest${n > 1 ? 's' : ''} loaded, ${mine} of your entries${!mine ? ' (check the username)' : ''}.${myImp ? ` ${myImp} of your lineups still have late-game players hidden: drop your DKEntries file, or re-download the standings after those games kick off.` : ''} Live stats refresh every 60 seconds and the rest of the slate re-sims after each pull.` : 'Pregame sim done. Drop the contest standings (.zip) for each contest to sweat it.');
    if (n && ST.res) {
      if (!SW.live) { SW.live = true; LIVEC.autoSim = true; LIVEC.auto = true; lcAutoOn(true, 60000); }
      else if (changed) { if (LIVEC.busy) LIVEC.again = true; else simLiveClassic(); }
      setTimeout(() => { if (!ST.lcSimR && !LIVEC.busy) simLiveClassic(); }, 6000); // ESPN slow or unreachable: sim from what is known
    }
  } catch (e) { console.error(e); swStatus(String(e.message || e)); }
  finally { SW.busy = false; swApplyTabs(); if (SW.again) { SW.again = false; swProcess(); } }
}
function renderSweat() {
  const el = $('#swContests'); if (!el) return; const ids = swCids();
  const rows = Array.from(ids).map((cid) => { const x = SW.info.get(cid) || {}; const C = (ST.lcStand || []).find((c) => c.cid === cid);
    return `<tr><td class="small" style="white-space:normal">${x.ok ? esc(shortName(x.name)) : `contest ${esc(cid)}${x.err ? ` <span style="color:var(--bad)">(${esc(x.err)})</span>` : ''}`}</td><td class="n">${x.ok ? '$' + x.fee.toFixed(2) : '-'}</td>
      <td class="n">${(x.entries || (C && C.total) || 0).toLocaleString() || '-'}</td><td class="n">${x.tiers && x.tiers.length ? x.tiers[x.tiers.length - 1][1].toLocaleString() + ' paid' : '<span class="muted">projected</span>'}</td>
      <td>${C ? `<span class="chip ok">loaded ${C.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>${C.nImp ? ` <span class="small muted">${C.nImp.toLocaleString()} with late players hidden</span>` : ''}${C.unk && C.unk.size ? ` <span class="small muted">${C.unk.size} names not matched</span>` : ''}` : '<span class="small" style="color:var(--bad)">drop its standings .zip</span>'}</td>
      <td class="n">${C ? (C.nMine || '<span style="color:var(--bad)">0</span>') : '-'}</td></tr>`; }).join('');
  const on = swOwnNote(); el.innerHTML = (on ? `<p class="small muted" style="margin-top:6px">${esc(on)}</p>` : '') + (rows ? `<div class="tw" style="border:0;margin-top:10px"><table class="nosort"><thead><tr><th>Contest</th><th class="n">Fee</th><th class="n">Entries</th><th class="n">Payouts</th><th>Standings</th><th class="n">Yours</th></tr></thead><tbody>${rows}</tbody></table></div>` : '');
  const hdr = $('#swSlate'); if (hdr) hdr.textContent = ST.games.length && (SW.dg || SW.csv) ? `${ST.games.length} games` : '';
}
/* one screen at a time: every section of the live view belongs to a tab */
const SW_TABS = [['setup', 'Contests'], ['odds', 'Odds & root for'], ['lineups', 'Your lineups'], ['now', 'Standings now'], ['players', 'Players'], ['games', 'Games']];
function swTabOf(node) { if (node.classList && node.classList.contains('pc-tiles')) return 'odds'; const h = node.querySelector && node.querySelector('h3'); const t = h ? h.textContent : '';
  if (/Contests from here|root for/i.test(t)) return 'odds'; if (/Your lineups/.test(t)) return 'lineups'; if (/Contest standings/.test(t)) return 'now';
  if (/Player finals/.test(t)) return 'players'; if (/Live slate/.test(t)) return 'games'; return null; }
function swApplyTabs() {
  const ready = document.body.classList.contains('sw-ready'); const hasRes = !!ST.lcSimR;
  if (!SW.tab) { SW.tab = store.get('swTab', 'setup'); } if (!SW_TABS.some(([k]) => k === SW.tab)) SW.tab = 'odds';
  if (!ready) SW.tab = 'setup'; else if (!SW.picked && SW.tab === 'setup' && hasRes) SW.tab = 'odds';
  const tab = SW.tab; const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };
  $$('#swTabs button').forEach((b) => { const k = b.dataset.swt; b.disabled = k !== 'setup' && !ready; b.setAttribute('aria-selected', String(k === tab)); });
  show($('#swSetup'), tab === 'setup');
  const w = $('#swWait'); const needRes = ['odds', 'lineups', 'players'].includes(tab) && !hasRes;
  if (w) { w.textContent = !(ST.lcStand || []).length ? 'Drop your contest standings on the Contests tab to see this.' : LIVEC.busy ? 'Simulating the rest of the slate and ranking every contest…' : 'Results show here after the first sim (it starts once standings are loaded).'; show(w, ready && needRes); }
  const pane = $('#pane-live'); if (pane) { pane.hidden = false; pane.style.display = tab === 'setup' || !ready ? 'none' : ''; Array.from(pane.children).forEach((c) => show(c, swTabOf(c) === tab && !(needRes && tab !== 'lineups'))); }
  // header: games final / live / to go, and when the current projection was simmed
  const G = (ST.lc && ST.lc.G) || {}; const nP = ST.games.filter((g) => G[g.gi] && G[g.gi].state === 'post').length, nI = ST.games.filter((g) => G[g.gi] && G[g.gi].state === 'in').length;
  const gs = $('#swGames'); if (gs) gs.textContent = ST.lc && ST.games.length ? `${nP} final · ${nI} live · ${ST.games.length - nP - nI} to go` : '';
  const ao = $('#swAsOf'); if (ao) ao.textContent = ST.lcSimR ? `sim ${ST.lcSimR.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${LIVEC.busy ? ' · updating' : ''}` : (LIVEC.busy ? 'simming…' : '');
}
function sweatBoot() {
  document.body.classList.add('sweat'); document.title = 'Main Slate Sweat';
  const pane = $('#pane-live'); pane.hidden = false;
  const box = document.createElement('div'); box.id = 'swBox'; box.className = 'card'; box.style.marginBottom = '16px';
  box.innerHTML = `<div class="row" style="justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px"><h3 style="font-size:22px">Main Slate Sweat <span id="swSlate" class="muted" style="font-size:16px"></span></h3><div class="row" style="gap:12px;align-items:center;flex-wrap:wrap"><span id="swGames" class="num small"></span><span id="swAsOf" class="small muted"></span><a class="small" href="${SHOWDOWN_URL}" target="_blank" rel="noopener">Showdown Sweat</a><button id="swTheme" class="small" title="Switch light / dark" aria-label="Switch light or dark mode"></button></div></div>
    <nav class="swtabs" id="swTabs" role="tablist">${SW_TABS.map(([k, l]) => `<button role="tab" data-swt="${k}">${l}</button>`).join('')}</nav><p class="note" id="swWait" style="display:none;margin-top:10px"></p>
    <div id="swSetup"><div class="row" style="gap:16px;align-items:flex-start;flex-wrap:wrap;margin-top:8px">
      <label class="small" style="display:flex;flex-direction:column;gap:4px">DraftKings username<input id="swUser" type="text" value="${esc(store.get('dkUser', '') || '')}" placeholder="username" style="width:200px"></label>
      <div class="drop" id="swDrop" role="button" tabindex="0" style="flex:1;min-width:300px;padding:22px"><b style="font-size:17px">Drop your contest standings (.zip)</b><span class="small muted">One file per contest, straight from DraftKings (contest page, Export standings, after lock). Fee, payouts and players load from the contest number in the file name. Players in games that have not kicked off show as LOCKED in DraftKings' file: drop a fresh download after each kickoff window, or drop your DKEntries file too so your own lineups are exact. Drop a projected ownership CSV (Name and ownership columns) to fill everyone else's hidden players by it.</span><input type="file" id="swFile" accept=".zip,.csv" multiple hidden></div></div>
    <details style="margin-top:8px" ${(store.get('swLinks', '') || '').trim() ? 'open' : ''}><summary class="small muted">Before lock? Paste contest links to load the slate and run the pregame sim early (optional)</summary>
      <textarea id="swLinks" rows="2" placeholder="https://www.draftkings.com/draft/contest/196403751" style="width:100%;margin-top:6px">${esc(store.get('swLinks', '') || '')}</textarea></details>
    <p class="small" id="swStatus" style="margin-top:8px"></p><div id="swContests"></div></div>`;
  pane.parentNode.insertBefore(box, pane);
  const setTheme = (t) => { document.documentElement.dataset.theme = t; const b = $('#swTheme'); if (b) b.textContent = t === 'dark' ? '☀ Light' : '☾ Dark'; };
  setTheme(store.get('swTheme', null) || 'dark'); // dark unless the visitor picked light
  $('#swTheme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; setTheme(t); store.set('swTheme', t); };
  $('#nsims').value = 3000; // pregame: enough for the slate odds without a long wait
  $$('#swTabs button').forEach((b) => b.onclick = () => { if (b.disabled) return; SW.tab = b.dataset.swt; SW.picked = true; store.set('swTab', SW.tab); swApplyTabs(); window.scrollTo(0, 0); });
  new MutationObserver(() => { if (SW.raf) return; SW.raf = requestAnimationFrame(() => { SW.raf = 0; swApplyTabs(); }); }).observe(pane, { childList: true, subtree: true });
  const go = () => { store.set('swLinks', $('#swLinks').value); swProcess(); };
  $('#swUser').onchange = () => { const u = $('#swUser').value.trim(); if (u === (store.get('dkUser', '') || '')) return; store.set('dkUser', u); (ST.lcStand || []).forEach(lcResolve); ST.lcSimR = null; renderSweat(); renderLiveClassic(); if ((ST.lcStand || []).length && ST.res) { if (LIVEC.busy) LIVEC.again = true; else simLiveClassic(); } swProcess(); };
  $('#swLinks').onchange = go; $('#swLinks').onpaste = () => setTimeout(go, 50);
  const fi = $('#swFile'), d = $('#swDrop'); const take = async (files) => {
    for (const f of files) { let txt = ''; try { txt = await readUpload(f); } catch (e) { toast(`${f.name}: ${e.message}`); continue; } const head = txt.slice(0, 400);
      if (/Entry ID/i.test(head) && /Contest ID/i.test(head)) { SW.entries = { txt, name: f.name }; continue; } // DKEntries: your lineups exactly, LOCKED or not
      if (/Roster Position/i.test(head) && !/EntryId/i.test(head)) { if (loadCSV(txt, f.name)) { SW.csv = true; SW.dg = null; SW.ran = false; ST.lcStand = []; ST.lcSimR = null; } continue; } // salary CSV fallback
      if (!/EntryId/i.test(head) && /own/i.test(head.split(/\r?\n/)[0] || '')) { if (swOwnership(txt, f.name)) { SW.ownNew = true; } else toast(`${f.name}: needs a Name column and an ownership column`); continue; }
      const cid = (/standings-(\d+)/i.exec(f.name) || /(\d{6,})/.exec(f.name) || [])[1]; if (!cid) { toast(`${f.name}: no contest number in the file name`); continue; } SW.files.set(cid, { file: f, name: f.name, t: Date.now() }); }
    go(); };
  fi.onchange = () => { const f = Array.from(fi.files); fi.value = ''; if (f.length) take(f); }; d.onclick = (e) => { if (e.target.tagName !== 'INPUT') fi.click(); };
  d.ondragover = (e) => { e.preventDefault(); d.classList.add('over'); }; d.ondragleave = () => d.classList.remove('over'); d.ondrop = (e) => { e.preventDefault(); d.classList.remove('over'); const f = Array.from(e.dataTransfer.files); if (f.length) take(f); };
  document.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', (e) => { if (e.target.closest && e.target.closest('#swDrop')) return; const f = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (!f.length) return; e.preventDefault(); SW.tab = 'setup'; SW.picked = false; take(f); });
  swStatus('Type your DraftKings username and drop your contest standings (.zip). That\'s it.');
  swApplyTabs(); if ($('#swLinks').value.trim()) go();
}
