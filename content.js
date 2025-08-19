
const TH = {
  minViews: 500,
  likeMin: 5.0,
  commentMin: 1.0,
  saveShareMin: 1.0,
  avgWatchMin: 40.0
};

let lastFetchedData = null;
let lastPanelPosition = { x: 0, y: 0 };

const qs = (s, r=document) => r.querySelector(s);
const get = (o,p,d=null)=>p.split(".").reduce((a,k)=> (a && (k in a)) ? a[k] : null, o) ?? d;

function pct(n,d){ return d > 0 ? (n/d*100) : 0; }

function getVideoAgeInDays(createTime) {
  const createDate = new Date(createTime * 1000); 
  const now = new Date();
  const diffMs = now - createDate;
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}
function getAwemeIdFromUrl(){
  
  const m = location.pathname.match(/\/tiktokstudio\/analytics\/(\d+)/);
  return m ? m[1] : null;
}

function buildInsightUrl(awemeId) {
  const types = [
    { insigh_type: "video_info", aweme_id: awemeId },
    { insigh_type: "item_search_terms", aweme_id: awemeId },
    { insigh_type: "video_traffic_source_percent_realtime", aweme_id: awemeId },
    { insigh_type: "video_retention_rate_realtime", aweme_id: awemeId },
    { insigh_type: "video_view_realtime", aweme_id: awemeId },
    { insigh_type: "video_total_duration_realtime", aweme_id: awemeId },
    { insigh_type: "video_per_duration_realtime", aweme_id: awemeId },
    { insigh_type: "video_finish_rate_realtime", aweme_id: awemeId },
    { insigh_type: "video_new_follower_realtime", aweme_id: awemeId },
    { insigh_type: "video_new_followers", aweme_id: awemeId },
    { insigh_type: "video_vv_history_48_hours", aweme_id: awemeId }
  ];

  const params = new URLSearchParams({
    locale: "en",
    aid: "1988",
    priority_region: "ID",
    region: "ID",
    tz_name: "Asia/Jakarta",
    app_name: "tiktok_creator_center",
    app_language: "en",
    device_platform: "web_pc",
    channel: "tiktok_web",
    os: "win",
    screen_width: String(window.screen.width),
    screen_height: String(window.screen.height),
    browser_language: navigator.language || "en-US",
    browser_platform: navigator.platform || "Win32",
    browser_name: "Mozilla",
    browser_version: navigator.userAgent,
    tz_offset: "25200",
    type_requests: JSON.stringify(types) 
  });

  return `https://www.tiktok.com/aweme/v2/data/insight/?${params.toString()}`;
}

async function fetchInsight(awemeId){
  const url = buildInsightUrl(awemeId);
  const res = await fetch(url, { method:"GET", credentials:"include", headers:{ "accept":"application/json,text/plain,*/*" }});
  if(!res.ok) throw new Error(`Fetch insight failed: ${res.status}`);
  return res.json();
}


function extractMetrics(json){
  
  const vi = json.video_info;
  const stats = vi?.statistics || {};

  let views = json.video_info.statistics.play_count;

  const likes = stats.digg_count || 0;
  const comments = stats.comment_count || 0;
  const shares = stats.share_count || 0;
  const saves = stats.collect_count || 0;

  
  const durationMs = get(vi, 'video.duration', 0);
  const durationSec = durationMs / 1000;

  
  let avgWatch = get(json, 'video_per_duration_realtime.value.value', null);
  if (avgWatch === null) {
    const totalPlayTime = get(json, 'video_total_duration_realtime.value.value', null);
    if (totalPlayTime && views > 0) avgWatch = totalPlayTime / views;
  }

  
  let finishRate = null;
  const finishRateObj = json.video_finish_rate_realtime;
  if (finishRateObj?.value?.value !== undefined) {
    finishRate = finishRateObj.value.value * 100; 
  } else {
    const retention = json.video_retention_rate_realtime?.value?.list;
    if (Array.isArray(retention) && retention.length > 0) {
      finishRate = retention[retention.length - 1].value * 100;
    }
  }

  const createTime = vi?.create_time || 0;
  
  return {
    views: Number(views || 0),
    likes: Number(likes || 0),
    comments: Number(comments || 0),
    shares: Number(shares || 0),
    saves: Number(saves || 0),
    durationSec: Number(durationSec || 0),
    avgWatch: (avgWatch != null) ? Number(avgWatch) : null,
    finishRate: (finishRate != null) ? Number(finishRate) : null,
    createTime: Number(createTime || 0) 
  };
}

function computeVerdict(m){
  const likeRate = pct(m.likes, m.views);
  const commentRate = pct(m.comments, m.views);
  const saveShareRate = pct(m.saves + m.shares, m.views);
  
  
  const avgWatchPct = (m.avgWatch !== null && m.durationSec > 0) 
    ? pct(m.avgWatch, m.durationSec) 
    : null;
  
  
  const finishMin = m.durationSec <= 15 ? 30 : 20;

  const checks = {
    views: m.views >= TH.minViews,
    like: likeRate >= TH.likeMin,
    comment: commentRate >= TH.commentMin,
    saveShare: saveShareRate >= TH.saveShareMin,
    avgWatch: (avgWatchPct !== null) ? (avgWatchPct >= TH.avgWatchMin) : null,
    finish: (m.finishRate !== null) ? (m.finishRate >= finishMin) : null
  };

  const ageInDays = getVideoAgeInDays(m.createTime);
  const isTooOld = ageInDays > 2;
  
  const provided = Object.values(checks).filter(v => v !== null);
  const passed = provided.filter(v => v === true).length;
  const likely = provided.length >= 4 && passed >= 4;

  return { 
    likeRate, 
    commentRate, 
    saveShareRate, 
    avgWatchPct, 
    finishMin, 
    checks, 
    likely,
    passed,
    totalChecks: provided.length,
    isTooOld,
    ageInDays
  };
}


function ensurePanel(){
  let panel = document.getElementById("ttra-fyp-analyzer");
  if (panel) {
    // Jika panel sudah ada, muat posisi terakhir
    const savedPos = loadPanelPosition();
    if (savedPos) {
      setTranslate(savedPos.x, savedPos.y, panel);
    }
    return panel;
  }
  panel = document.createElement("div");
  panel.id = "ttra-fyp-analyzer";
  panel.innerHTML = `
    <div class="ttra-card">
      <div class="ttra-actions">
        <!-- <label class="ttra-auto"><input type="checkbox" id="ttra-auto"> Auto 30s</label> -->
        <button class="ttra-btn" id="ttra-refresh" title="Refresh data">
            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <path d="M21 3V8M21 8H16M21 8L18 5.29168C16.4077 3.86656 14.3051 3 12 3C7.02944 3 3 7.02944 3 12C3 16.9706 7.02944 21 12 21C16.2832 21 19.8675 18.008 20.777 14" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path> </g></svg>
        </button>
        <button class="ttra-btn ttra-btn-download" id="ttra-download" title="Download to JSON">
            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <path d="M3 15C3 17.8284 3 19.2426 3.87868 20.1213C4.75736 21 6.17157 21 9 21H15C17.8284 21 19.2426 21 20.1213 20.1213C21 19.2426 21 17.8284 21 15" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path> <path d="M12 3V16M12 16L16 11.625M12 16L8 11.625" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path> </g></svg>
        </button>
        <button class="ttra-close" title="Close">
            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <path d="M20.7457 3.32851C20.3552 2.93798 19.722 2.93798 19.3315 3.32851L12.0371 10.6229L4.74275 3.32851C4.35223 2.93798 3.71906 2.93798 3.32854 3.32851C2.93801 3.71903 2.93801 4.3522 3.32854 4.74272L10.6229 12.0371L3.32856 19.3314C2.93803 19.722 2.93803 20.3551 3.32856 20.7457C3.71908 21.1362 4.35225 21.1362 4.74277 20.7457L12.0371 13.4513L19.3315 20.7457C19.722 21.1362 20.3552 21.1362 20.7457 20.7457C21.1362 20.3551 21.1362 19.722 20.7457 19.3315L13.4513 12.0371L20.7457 4.74272C21.1362 4.3522 21.1362 3.71903 20.7457 3.32851Z" fill="#dc2626"></path> </g></svg>
        </button>
      </div>
      <div class="ttra-header">
        <div>
          <div class="ttra-h1"><span style="color:#ff2c57;">FYP</span><span style="margin:0px 5px">Radar</span><span class="ttra-logo"><svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <path fill-rule="evenodd" clip-rule="evenodd" d="M3.46447 3.46447C2 4.92893 2 7.28595 2 12C2 16.714 2 19.0711 3.46447 20.5355C4.92893 22 7.28595 22 12 22C16.714 22 19.0711 22 20.5355 20.5355C22 19.0711 22 16.714 22 12C22 7.28595 22 4.92893 20.5355 3.46447C19.0711 2 16.714 2 12 2C7.28595 2 4.92893 2 3.46447 3.46447ZM13.75 10C13.75 10.4142 14.0858 10.75 14.5 10.75H15.1893L13.1768 12.7626C13.0791 12.8602 12.9209 12.8602 12.8232 12.7626L11.2374 11.1768C10.554 10.4934 9.44598 10.4934 8.76256 11.1768L6.46967 13.4697C6.17678 13.7626 6.17678 14.2374 6.46967 14.5303C6.76256 14.8232 7.23744 14.8232 7.53033 14.5303L9.82322 12.2374C9.92085 12.1398 10.0791 12.1398 10.1768 12.2374L11.7626 13.8232C12.446 14.5066 13.554 14.5066 14.2374 13.8232L16.25 11.8107V12.5C16.25 12.9142 16.5858 13.25 17 13.25C17.4142 13.25 17.75 12.9142 17.75 12.5V10C17.75 9.58579 17.4142 9.25 17 9.25H14.5C14.0858 9.25 13.75 9.58579 13.75 10Z" fill="#ff2c57"></path> </g></svg></span></div>
          <div class="ttra-sub">Your early-warning system for TikTok FYP !</div>
        </div>
      </div>
      <div id="ttra-date-container" class="ttra-date-container">
      </div>

      <div class="ttra-metrics-container">
        <div class="ttra-metrics-column">
          <div><div class="ttra-hint" title="Like Rate → (likes ÷ views ×100) | Target: 5–10% | Good: >10% | Weak: <3%">Like Rate</div><div class="ttra-big" id="tt-like" title="Like Rate → (likes ÷ views ×100) | Target: 5–10% | Good: >10% | Weak: <3%">—</div></div>
          <div><div class="ttra-hint" title="Comment Rate → Target: 1–2% | Good: >2% | Weak: <0.5%">Comment Rate</div><div class="ttra-big" id="tt-comment" title="Comment Rate → Target: 1–2% | Good: >2% | Weak: <0.5%">—</div></div>
          <div><div class="ttra-hint" title="Save & Share → Target ≥1% | Good: 3–5% | Weak: <0.5%">Save+Share Rate</div><div class="ttra-big" id="tt-ss" title="Save & Share → Target ≥1% | Good: 3–5% | Weak: <0.5%">—</div></div>
        </div>
        
        <div class="ttra-metrics-column">
          <div><div class="ttra-hint" title="Watch Time / Completion → Avg. ≥40% of video duration">Avg Watch / Duration</div><div class="ttra-big" id="tt-avg" title="Watch Time / Completion → Avg. ≥40% of video duration">—</div></div>
          <div><div class="ttra-hint" title="Finish Rate ≥20% (≤15s: ideal >30%, 30–60s: >20%)">Finish Rate (min dyn)</div><div class="ttra-big" id="tt-fin" title="Finish Rate ≥20% (≤15s: ideal >30%, 30–60s: >20%)">—</div></div>
          <div><div class="ttra-hint" title="Views → Target ≥500 | Good: 1,000+ | Weak: <200">Views (≈1h)</div><div class="ttra-big" id="tt-views" title="Views → Target ≥500 | Good: 1,000+ | Weak: <200">—</div></div>
        </div>
      </div>

      <div class="ttra-badges" id="tt-badges"></div>
      <div class="ttra-verdict" id="tt-verdict">Refresh…</div>
      <div class="ttra-ai-analyzer" id="ttra-ai-analyzer"></div>
      <div class="ttra-footer">
        <div class="ttra-download-container">
            <div>
                <span>By <a href="https://github.com/karjok" target="blank_">Karjok Pangesty</a></span>
            </div>
        </div>
      </div>
  `;
    
  document.body.appendChild(panel);
  const {xOffset, yOffset} = makePanelDraggable(panel);

  qs(".ttra-close", panel).addEventListener("click", ()=> {
    savePanelPosition(xOffset, yOffset);
    panel.remove();
  });
  qs("#ttra-download", panel).addEventListener("click", downloadJSON);
  
  
  qs("#ttra-refresh", panel).addEventListener("click", runAnalysis);
//   let timer = null;
//   const auto = qs("#ttra-auto", panel);
//   auto.addEventListener("change", ()=>{
//     if (auto.checked) {
//       timer = setInterval(runAnalysis, 30000);
//       runAnalysis();
//     } else if (timer) {
//       clearInterval(timer);
//       timer = null;
//     }
//   });

  return panel;
}


function savePanelPosition(x, y) {
  sessionStorage.setItem('ttfypPanelPosition', JSON.stringify({x, y}));
}

function loadPanelPosition() {
  const pos = sessionStorage.getItem('ttfypPanelPosition');
  return pos ? JSON.parse(pos) : null;
}
function makePanelDraggable(panel) {
  let isDragging = false;
  let currentX;
  let currentY;
  let initialX;
  let initialY;
  const savedPos = loadPanelPosition();
  let xOffset = savedPos?.x || 0;
  let yOffset = savedPos?.y || 0;

  setTranslate(xOffset, yOffset, panel);

  const actions = panel.querySelector(".ttra-actions");
  
  actions.addEventListener("mousedown", dragStart);
  document.addEventListener("mouseup", dragEnd);
  document.addEventListener("mousemove", drag);

  function dragStart(e) {
    initialX = e.clientX - xOffset;
    initialY = e.clientY - yOffset;
    
    if (e.target === actions || actions.contains(e.target)) {
      isDragging = true;
      panel.classList.add("dragging");
    }
  }

  function dragEnd(e) {
    initialX = currentX;
    initialY = currentY;
    
    isDragging = false;
    panel.classList.remove("dragging");
    
    savePanelPosition(xOffset, yOffset);
  }

  function drag(e) {
    if (isDragging) {
      e.preventDefault();
      
      currentX = e.clientX - initialX;
      currentY = e.clientY - initialY;
      
      const maxX = window.innerWidth - panel.offsetWidth;
      const maxY = window.innerHeight - panel.offsetHeight;
      
      currentX = Math.max(-maxX, Math.min(currentX, maxX));
      currentY = Math.max(-maxY, Math.min(currentY, maxY));
      
      xOffset = currentX;
      yOffset = currentY;
      
      setTranslate(xOffset, yOffset, panel);
    }
  }
  return {xOffset, yOffset};
}
function setTranslate(xPos, yPos, el) {
    el.style.transform = `translate3d(${xPos}px, ${yPos}px, 0)`;
}


function formatCreateTime(timestamp) {
  if (!timestamp || timestamp <= 0) {
    return {
      absolute: "N/A",
      relative: "N/A",
      ageInDays: null
    };
  }

  const date = new Date(timestamp * 1000);
  const absolute = formatAbsoluteTime(date);
  const relative = formatRelativeTime(date);
  const ageInDays = Math.floor((Date.now() - date) / (1000 * 60 * 60 * 24));

  return {
    absolute,
    relative,
    ageInDays
  };
}

function formatAbsoluteTime(date) {
  
  const options = {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  };
  
  const formatter = new Intl.DateTimeFormat('id-ID', options);
  const parts = formatter.formatToParts(date);
  
  const day = parts.find(p => p.type === 'day').value;
  const month = parts.find(p => p.type === 'month').value;
  const year = parts.find(p => p.type === 'year').value;
  const hour = parts.find(p => p.type === 'hour').value;
  const minute = parts.find(p => p.type === 'minute').value;
  const second = parts.find(p => p.type === 'second').value;
  
  return `${day}/${month}/${year} ${hour}:${minute}:${second} WIB`;
}

function formatRelativeTime(date) {
  const now = new Date();
  const diffMs = now - date;
  const diffSec = Math.round(diffMs / 1000);
  
  if (diffSec < 60) {
    return `${diffSec} secs ago`;
  }
  
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} minutes ago`;
  }
  
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) {
    return `${diffHour} hours ago`;
  }
  
  const diffDay = Math.round(diffHour / 24);
  if (diffDay === 1) {
    return 'yesterday';
  }
  
  if (diffDay < 30) {
    return `${diffDay} days ago`;
  }
  
  const diffMonth = Math.round(diffDay / 30);
  if (diffMonth < 12) {
    return `${diffMonth} month ago`;
  }
  
  return 'more than one year ago';
}

function setBadge(ok,label){
  const cls = ok===null ? "ttra-badge muted" : ok ? "ttra-badge ok" : "ttra-badge bad";
  const el = document.createElement("span");
  el.className = cls; el.textContent = `${label}: ${ok===null?'N/A':(ok?'PASS':'FAIL')}`;
  return el;
}

function render(panel, m, v){
  
  qs("#tt-like", panel).innerHTML = isFinite(v.likeRate) 
    ? `${v.likeRate.toFixed(2)}% <span class='real-count'>(${m.likes} likes)</span>` 
    : "—";
  
  qs("#tt-comment", panel).innerHTML = isFinite(v.commentRate) 
    ? `${v.commentRate.toFixed(2)}% <span class='real-count'>(${m.comments} comments)</span>` 
    : "—";
  
  qs("#tt-ss", panel).innerHTML = isFinite(v.saveShareRate) 
    ? `${v.saveShareRate.toFixed(2)}% <span class='real-count'>(${m.saves + m.shares} saves+shares)</span>` 
    : "—";

  const avgTxt = (v.avgWatchPct !== null && isFinite(v.avgWatchPct)) 
    ? v.avgWatchPct.toFixed(2)+"%" 
    : "—";
  qs("#tt-avg", panel).innerHTML = avgTxt;

  const finTxt = (m.finishRate !== null) 
    ? `${m.finishRate.toFixed(2)}% <span class='real-count'>(min ${v.finishMin}%)</span>` 
    : "—";
  qs("#tt-fin", panel).innerHTML = finTxt;

  qs("#tt-views", panel).innerHTML = m.views.toLocaleString();
  
  const createTimeData = formatCreateTime(m.createTime);
  qs("#ttra-date-container", panel).innerHTML = `<span class="ttra-date"><b>Post Date:</b> ${createTimeData.absolute} (${createTimeData.relative})</span>`


  
  const badges = qs("#tt-badges", panel); 
  badges.innerHTML = "";
  badges.append(
    setBadge(v.checks.views, "Views"),
    setBadge(v.checks.like, "Like"),
    setBadge(v.checks.comment, "Comment"),
    setBadge(v.checks.saveShare, "Save+Share"),
    setBadge(v.checks.avgWatch, "AvgWatch"),
    setBadge(v.checks.finish, "Finish"),
  );

  
  const ver = qs("#tt-verdict", panel);
  let verdictText = "";
  
  if (v.isTooOld) {
    verdictText = `Video too old to FYP (${v.ageInDays} days)`;
    ver.className = "ttra-verdict muted";
  } 
  else if (v.totalChecks < 4) {
    verdictText = "Not Enough Data";
    ver.className = "ttra-verdict muted";
  } 
  else if (v.likely) {
    verdictText = "HIGH FYP POTENTIAL";
    ver.className = "ttra-verdict ok";
  } 
  else {
    verdictText = `LOW FYP POTENTIAL (${v.passed}/${v.totalChecks})`;
    ver.className = "ttra-verdict bad";
  }
  
  ver.textContent = verdictText;
}

async function runAnalysis(){
  const awemeId = getAwemeIdFromUrl();
  const panel = ensurePanel();
  const ver = qs("#tt-verdict", panel);

  if (!awemeId) { ver.textContent = "There is no post id in URL."; ver.className="ttra-verdict bad"; return; }

  ver.textContent = "Fetching insight…"; ver.className = "ttra-verdict";
  try {
    const json = await fetchInsight(awemeId);
    lastFetchedData = json;  
    const m = extractMetrics(json);
    const v = computeVerdict(m);
    render(panel, m, v);
  } catch (e) {
    console.error(e);
    ver.textContent = `Something went wrong: ${e.message}`
    ver.className = "ttra-verdict bad";
  }
}

function downloadJSON() {
  if (!lastFetchedData) {
    alert('There is no data to download. Please refresh.');
    return;
  }

  try {
    
    const awemeId = getAwemeIdFromUrl() || 'unknown';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `fyp-analyzer-${awemeId}-${timestamp}.json`;
    
    
    const jsonStr = JSON.stringify(lastFetchedData, null, 2);
    
    
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    
    
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    
  } catch (error) {
    console.error('Failed to download JSON:', error);
    alert('Failed to download. See console to check the error');
  }
}


chrome.runtime.onMessage.addListener((msg)=>{
  if (msg?.type === "TT_ANALYZER_NOT_ON_PAGE") {
    alert("Buka halaman: https://www.tiktok.com/tiktokstudio/analytics/<aweme_id> then click the extention icon.");
  } else if (msg?.type === "RUN_TIKTOK_ANALYSIS") {
    runAnalysis();
  }
});
