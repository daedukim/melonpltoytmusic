"use strict";
const root = "https://daedukim.github.io/melonpltoytmusic/";
let stopPending = false, sessionKey, service, timer, job, rows = [], loading = false, mode = "melon";
let filter = "all", limit = 80, modeChanged = false;
const busy = () => job?.phase === "preview";
const statusText = {waiting:"대기", ready:"음원 확인", duplicate:"중복", miss:"확인 필요", error:"조회 실패"};
const phases = {loaded:"불러오기 완료", preview:"공식 앨범 확인 중", stopped:"확인 중단", review:"미리보기 완료"};
const $ = id => document.getElementById(id);
const all = sel => [...document.querySelectorAll(sel)];
const playlistTitle = $("playlistTitle");
const collator = new Intl.Collator("ko", {numeric:true, sensitivity:"base"});
const sortButtons = all("[data-sort]");
let sortKey = null, sortDirection = 1;
const music = "https://music.youtube.com/";
const icon = name => '<svg aria-hidden="true"><use href="./icons.svg#' + name + '"/></svg>';
function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
}
function showError(message) {
  $("error").hidden = !message;
  $("error").textContent = message || "";
}

function controls() {
  const locked = loading || busy();
  for (const el of all(".modes button,.controls input,#join,#read")) el.disabled = locked;
  $("preview").disabled = !job || locked || modeChanged;
  $("preview").hidden = mode === "melon" || busy();
  $("read").hidden = mode !== "melon" || busy();
  $("stop").hidden = !busy();
  $("results").hidden = !job;
  $("access").hidden = !!sessionKey;
  $("quota").hidden = $("source").hidden = !sessionKey;
  $("csvHelp").hidden = !sessionKey || mode !== "upload";
}
async function api(action, body) {
  if (!service) {
    const config = await fetch("./server.json", {cache:"no-store", credentials:"omit", redirect:"error"});
    if (!config.ok) throw Error("아직 매칭 서버가 연결되지 않았습니다.");
    const {host} = await config.json();
    if (!/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host)) throw Error("매칭 서버 주소를 확인하세요.");
    service = "https://" + host;
  }
  const headers = {"Content-Type":"application/json"};
  if (sessionKey) headers.Authorization = "Bearer " + sessionKey;
  const res = await fetch(service + "/api/" + action, {
    method:"POST", credentials:"omit", referrerPolicy:"no-referrer", redirect:"error",
    headers, body:JSON.stringify({job:job?.id, since:job?.revision, ...body}),
    signal:AbortSignal.timeout(90000)
  });
  if (res.status === 403) {
    sessionKey = job = null;
    rows = [];
    $("rows").replaceChildren();
    $("status").textContent = "초대 링크 대기 중";
    document.querySelector("progress").hidden = true;
    throw Error("초대가 만료되었거나 유효하지 않습니다. 초대 링크를 다시 열어 주세요.");
  }
  if (!res.headers.get("Content-Type")?.includes("application/json")) throw Error("매칭 서버에 연결할 수 없습니다.");
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "매칭 서버에 연결할 수 없습니다.");
  if (action === "init") sessionKey = data.sessionKey;
  const {remaining, daily, limit} = data.guest;
  $("quota").textContent = "오늘 남은 매칭 " + remaining + " / " + daily + "회 · 회당 " + limit + "곡";
  return data.job;
}
function group(r) {
  return ["miss","error"].includes(r.status) ? "missing" : r.status;
}
function setSort(key) {
  sortDirection = key && key === sortKey ? -sortDirection : 1;
  sortKey = key;
  $("resetSort").disabled = !key;
  for (const button of sortButtons) {
    const active = button.dataset.sort === key;
    const ascending = sortDirection === 1;
    const name = button.textContent.trim();
    button.setAttribute("aria-pressed", active);
    button.setAttribute("aria-label", name + (active ? (ascending ? " 오름차순" : " 내림차순") : ""));
    button.title = name + (active && ascending ? " 내림차순 정렬" : " 오름차순 정렬");
    button.innerHTML = name + icon(active ? (ascending ? "arrow-up" : "arrow-down") : "chevrons-up-down");
  }
}
function compareRows(a, b) {
  const byIndex = a.index - b.index;
  if (sortKey === "index") return sortDirection * byIndex;
  return sortDirection * collator.compare(a[sortKey] ?? "", b[sortKey] ?? "") || byIndex;
}
function renderRows() {
  const q = $("search").value.toLowerCase().trim();
  const visible = rows.filter(r => (filter === "all" || group(r) === filter)
    && (!q || [r.artist,r.title,r.album,r.match?.title].join(" ").toLowerCase().includes(q)));
  if (sortKey) visible.sort(compareRows);
  else if (["preview","review","stopped"].includes(job?.phase)) visible.sort((a,b) => b.revision - a.revision);
  $("rows").innerHTML = visible.slice(0,limit).map(r => {
    const m = r.match;
    const img = m?.image ? '<img alt="" loading="lazy" src="'+esc(m.image)+'">' : icon("music-2");
    const link = m ? '<a target="_blank" rel="noopener" href="'+music+'watch?v='+encodeURIComponent(m.videoId)+'">'
      +esc(m.title)+icon("arrow-up-right")+'</a><small>'+esc([...new Set(m.artists)].join(", "))+' · '+esc(m.album)+' #'+m.number+'</small>'
      +(m.editionNote ? '<small class="edition">'+esc(m.editionNote)+'</small>' : "")
      : r.status === "waiting" ? '<span class="blank">-</span>'
      : '<a target="_blank" rel="noopener" href="'+music+'search?q='+encodeURIComponent(r.artist+" "+r.title)+'">직접 검색'+icon("arrow-up-right")+'</a>';
    const reason = group(r) === "missing" && r.message ? '<div class="reason">'+esc(r.message)+'</div>' : "";
    const label = statusText[r.status];
    return '<div class="grid row"><span class="num">'+r.index+'</span><div class="track"><span class="art">'+img
      +'</span><div><strong>'+esc(r.title)+'</strong><small>'+esc(r.artist)+'</small></div></div><div class="album">'+esc(r.album)
      +'</div><div>'+link+reason+'</div><span class="badge '+r.status+'">'
      +(r.status==="ready" ? icon("check") : "")+label+'</span></div>';
  }).join("");
  $("more").hidden = visible.length <= limit;
  $("empty").hidden = visible.length !== 0;
  $("copy").hidden = filter !== "missing" || !visible.length;
  return visible;
}

function render() {
  controls();
  if (!job) {
    if (sessionKey) $("status").textContent = mode === "melon" ? "멜론 공개 목록 대기 중" : "CSV 파일 선택 대기 중";
    return;
  }
  const counts = {};
  for (const r of rows) counts[group(r)] = (counts[group(r)] || 0) + 1;
  counts.all = rows.length;
  for (const btn of all("#tabs button")) {
    btn.querySelector("b").textContent = counts[btn.dataset.filter] || 0;
    btn.setAttribute("aria-pressed",btn.dataset.filter === filter);
  }
  const progress = document.querySelector("progress");
  progress.hidden = !busy();
  progress.max = rows.length || 1;
  progress.value = rows.length - (counts.waiting || 0);
  $("status").textContent = phases[job.phase] + " · " + (busy() ? progress.value+" / "+rows.length+"곡  "+job.current : rows.length+"곡");
  showError(job.error);
  renderRows();
}
async function action(op, body = {}) {
  if (loading) {
    if (op === "stop") stopPending = true;
    return;
  }
  clearTimeout(timer);
  loading = true;
  controls();
  showError("");
  let retry = 1100;
  try {
    const next = await api(op,body);
    if (next) {
      if (job?.id !== next.id) {
        filter = "all"; rows = []; limit = 80; $("search").value = "";
        setSort(null);
        playlistTitle.value = next.name;
        modeChanged = false;
      }
      for (const row of next.rows) rows[row.index - 1] = row;
      job = next;
    }
    render();
  } catch (e) {
    retry = 5000;
    showError(e instanceof TypeError || e.name === "TimeoutError" ? "매칭 서버와 연결할 수 없습니다. 잠시 후 다시 시도하세요." : e.message);
  } finally {
    loading = false;
    controls();
    if (stopPending && busy()) timer = setTimeout(() => action("stop"), 0);
    else if (busy()) timer = setTimeout(() => action("state"), retry);
    stopPending = false;
  }
}
function setMode(selected) {
  mode = selected;
  for (const btn of all(".modes button")) {
    $(btn.dataset.mode).hidden = selected !== btn.dataset.mode;
    btn.setAttribute("aria-pressed", selected === btn.dataset.mode);
  }
  $("csvHelp").hidden = mode !== "upload";
  modeChanged = !job || job.mode !== mode || (mode === "melon" && $("melon").value.trim() !== job.url);
  showError("");
  if (job) controls(); else render();
}
for (const b of all(".modes button")) b.onclick = () => {
  setMode(b.dataset.mode);
  if (mode === "melon") $("melon").focus();
};

$("upload").onchange = async () => {
  const f = $("upload").files[0];
  if (!f) return;
  $("upload").value = "";
  modeChanged = true;
  controls();
  if (!f.name.toLowerCase().endsWith(".csv")) return showError("CSV 파일을 선택하세요.");
  if (f.size > 3*1024*1024) return showError("3MB 이하 CSV를 선택하세요.");
  const reader = new FileReader();
  reader.onload = () => action("load",{name:f.name,upload:reader.result.split(",")[1]});
  reader.onerror = () => showError("파일을 읽을 수 없습니다.");
  reader.readAsDataURL(f);
};
$("melon").oninput = () => {modeChanged = job?.url !== $("melon").value.trim(); controls()};
$("melon").onkeydown = e => {
  if (e.key === "Enter" && !e.isComposing) $("read").click();
};
$("read").onclick = () => {
  const url = $("melon").value.trim();
  if (!url) return showError("멜론 플레이리스트 링크 또는 번호를 입력하세요.");
  action("load",{url});
};
$("preview").onclick = () => action("preview");
$("stop").onclick = () => action("stop");
$("more").onclick = () => {limit += 100; renderRows()};
$("search").oninput = () => {limit = 80; renderRows()};
for (const button of [...sortButtons, $("resetSort")]) button.onclick = () => {
  setSort(button.dataset.sort || null);
  renderRows();
};
setSort(null);
for (const b of all("#tabs button")) b.onclick = () => {filter = b.dataset.filter; limit = 80; render()};
for (const b of all(".close")) b.onclick = () => b.closest("dialog").close();
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(renderRows().map(r => [r.title,r.artist,r.album].join(" / ")).join("\n"));
    $("toast").textContent = "미매칭 목록을 복사했습니다.";
    $("toast").hidden = false;
    setTimeout(() => $("toast").hidden = true,2200);
  } catch { showError("클립보드 접근 권한을 확인하세요.") }
};

function join(raw) {
  let url;
  try { url = new URL(raw.trim()) } catch {}
  const invite = url && new URLSearchParams(url.hash.slice(1)).get("invite");
  if (!invite || url.origin + url.pathname !== root || !/^[A-Za-z0-9_-]{43}$/.test(invite)) {
    showError("전달받은 초대 링크 전체를 입력하세요.");
    return;
  }
  $("invite").value = "";
  action("init",{invite});
}
$("join").onclick = () => join($("invite").value);
$("invite").onkeydown = e => { if (e.key === "Enter" && !e.isComposing) $("join").click() };
function acceptLink() {
  if (!location.hash) return;
  const url = location.href;
  history.replaceState(null, "", location.pathname);
  if (!sessionKey) join(url);
}
window.addEventListener("hashchange", acceptLink);
acceptLink();
