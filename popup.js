// ============================================================
// popup.js  ——  弹窗逻辑
// ============================================================
'use strict';

// ---------- DOM 快捷引用 ----------
const $ = id => document.getElementById(id);

const DOM = {
  app:             $('app'),
  loading:         $('loading'),
  levelBadge:      $('level-badge'),
  totalMin:        $('total-min'),
  mascot:          $('mascot'),
  rankName:        $('rank-name'),
  barSlack:        $('bar-slack'),
  barLearn:        $('bar-learn'),
  barIdk:          $('bar-idk'),
  numSlack:        $('num-slack'),
  numLearn:        $('num-learn'),
  numIdk:          $('num-idk'),
  timelineGrid:    $('timeline-grid'),
  recordList:      $('record-list'),
  notifyThreshold: $('notify-threshold'),
  saveSettings:    $('save-settings'),
  correctModal:    $('correct-modal'),
  correctLearn:    $('correct-learn'),
  correctSlack:    $('correct-slack'),
  correctCancel:   $('correct-cancel'),
  animLayer:       $('anim-layer'),
  animText:        $('anim-text'),
};

// ---------- 当前等级缓存（用于检测升降级） ----------
let prevLevel = null;
let pendingCorrect = null; // { index, record }

// ---------- 等级 → 小人姿势 ----------
const MASCOT_CLASSES = {
  1: 'mascot-idle',
  2: 'mascot-idle',
  3: 'mascot-lying',
  4: 'mascot-lying',
  5: 'mascot-splat',
  6: 'mascot-splat',
  7: 'mascot-rainbow',
};

// ============================================================
// 数据加载
// ============================================================
async function loadData() {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(null, data => {
      if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
      else resolve(data);
    });
  });
}

// ============================================================
// 渲染主面板
// ============================================================
function render(data) {
  // 1. 等级信息
  const total = data.totalSlackMinutes || 0;
  const lvInfo = getLevelInfo(total);

  DOM.levelBadge.textContent = `LV${lvInfo.level}`;
  DOM.totalMin.textContent   = `总摆烂 ${total} 分钟`;
  DOM.rankName.textContent   = lvInfo.name;

  // 小人姿势
  const mascotClass = MASCOT_CLASSES[lvInfo.level] || 'mascot-idle';
  DOM.mascot.className = mascotClass;

  // 彩虹边框（LV7）
  const hdr  = document.getElementById('hdr');
  const hpSec = document.getElementById('hp-section');
  if (lvInfo.rainbow) {
    hdr.classList.add('rainbow-border');
    hpSec.classList.add('rainbow-border');
  } else {
    hdr.classList.remove('rainbow-border');
    hpSec.classList.remove('rainbow-border');
    hdr.style.borderColor  = lvInfo.color;
    DOM.rankName.style.color = lvInfo.color;
  }

  // 2. 今日数据
  const today = data.today || {};
  const slackMin = today.slackMin || 0;
  const learnMin = today.learnMin || 0;
  const idkMin   = today.idkMin   || 0;
  const dayTotal = slackMin + learnMin + idkMin || 1;

  DOM.numSlack.textContent = slackMin;
  DOM.numLearn.textContent = learnMin;
  DOM.numIdk.textContent   = idkMin;

  DOM.barSlack.style.width = Math.min(100, (slackMin / dayTotal) * 100) + '%';
  DOM.barLearn.style.width = Math.min(100, (learnMin / dayTotal) * 100) + '%';
  DOM.barIdk.style.width   = Math.min(100, (idkMin   / dayTotal) * 100) + '%';

  // 3. 升降级检测（首次加载不提示）
  if (prevLevel !== null && prevLevel !== lvInfo.level) {
    const up = lvInfo.level > prevLevel;
    showRankAnim(up ? `▲ 升级！${lvInfo.name}` : `▼ 降级…${lvInfo.name}`);
  }
  prevLevel = lvInfo.level;

  // 4. 时间轴
  renderTimeline(today.records || []);

  // 5. 记录列表
  renderRecords(today.records || []);

  // 6. 设置
  const settings = data.settings || {};
  DOM.notifyThreshold.value = settings.notifyThreshold || 30;

  // 显示主面板
  DOM.loading.style.display = 'none';
  DOM.app.classList.remove('hidden');
}

// ============================================================
// 时间轴（今日 24h × 每格 15 分钟 = 96 格）
// ============================================================
function renderTimeline(records) {
  const COLS = 96;
  const STEP = 15; // minutes per cell

  // 初始化格子
  const cells = new Array(COLS).fill('empty');

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();

  records.forEach(rec => {
    if (!rec.start) return;
    const startMs = new Date(rec.start).getTime();
    const durMs   = (rec.duration || 0) * 60 * 1000;
    const endMs   = startMs + durMs;

    const startCell = Math.floor((startMs - todayStartMs) / (STEP * 60 * 1000));
    const endCell   = Math.ceil( (endMs   - todayStartMs) / (STEP * 60 * 1000));

    for (let i = Math.max(0, startCell); i < Math.min(COLS, endCell); i++) {
      if (rec.type === 'slack' || rec.type === 'learn' || rec.type === 'idk') {
        cells[i] = rec.type;
      }
    }
  });

  DOM.timelineGrid.innerHTML = '';
  cells.forEach(c => {
    const div = document.createElement('div');
    div.className = `tl-cell tl-${c}`;
    DOM.timelineGrid.appendChild(div);
  });
}

// ============================================================
// 记录列表
// ============================================================
function renderRecords(records) {
  DOM.recordList.innerHTML = '';

  if (!records.length) {
    const li = document.createElement('li');
    li.style.cssText = 'color:var(--dim);font-size:10px;padding:4px';
    li.textContent = '今天还没有记录～';
    DOM.recordList.appendChild(li);
    return;
  }

  // 倒序显示（最新在上）
  [...records].reverse().forEach((rec, revIdx) => {
    const origIdx = records.length - 1 - revIdx;
    const li = document.createElement('li');
    li.className = 'rec-item';

    const dot = document.createElement('div');
    dot.className = `rec-type rec-${rec.type || 'idk'}`;

    const titleEl = document.createElement('span');
    titleEl.className = 'rec-title';
    titleEl.title     = rec.title || '无标题';
    titleEl.textContent = rec.title || '无标题';

    const durEl = document.createElement('span');
    durEl.className = 'rec-dur';
    durEl.textContent = `${rec.duration || 0}m`;

    li.appendChild(dot);
    li.appendChild(titleEl);
    li.appendChild(durEl);

    // idk 记录显示修正按钮
    if (rec.type === 'idk') {
      const btn = document.createElement('button');
      btn.className = 'correct-btn';
      btn.textContent = '✏️';
      btn.title = '修正记录';
      btn.addEventListener('click', () => openCorrectModal(origIdx, rec));
      li.appendChild(btn);
    }

    DOM.recordList.appendChild(li);
  });
}

// ============================================================
// 修正弹窗
// ============================================================
function openCorrectModal(index, record) {
  pendingCorrect = { index, record };
  DOM.correctModal.classList.remove('hidden');
}
function closeCorrectModal() {
  pendingCorrect = null;
  DOM.correctModal.classList.add('hidden');
}

DOM.correctCancel.addEventListener('click', closeCorrectModal);

async function applyCorrection(newType) {
  if (!pendingCorrect) return;
  closeCorrectModal();

  const { index, record } = pendingCorrect;
  chrome.runtime.sendMessage({
    type:     'CORRECT_RECORD',
    index,
    newType,
    duration: record.duration || 0,
  }, () => {
    // 重新加载数据刷新面板
    loadData().then(render);
  });
}

DOM.correctLearn.addEventListener('click', () => applyCorrection('learn'));
DOM.correctSlack.addEventListener('click', () => applyCorrection('slack'));

// ============================================================
// 升降级动画
// ============================================================
function showRankAnim(text) {
  DOM.animText.textContent = text;
  DOM.animLayer.classList.remove('hidden');
  setTimeout(() => DOM.animLayer.classList.add('hidden'), 1800);
}

// ============================================================
// 保存设置
// ============================================================
DOM.saveSettings.addEventListener('click', async () => {
  const threshold = parseInt(DOM.notifyThreshold.value, 10);
  if (isNaN(threshold) || threshold < 1) return;

  chrome.storage.local.get(['settings'], res => {
    const settings = res.settings || {};
    settings.notifyThreshold = threshold;
    chrome.storage.local.set({ settings }, () => {
      DOM.saveSettings.textContent = '✓ 已保存';
      setTimeout(() => (DOM.saveSettings.textContent = '保存'), 1200);
    });
  });
});

// ============================================================
// 监听 storage 变化（后台更新时实时刷新）
// ============================================================
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.today || changes.totalSlackMinutes)) {
    loadData().then(render);
  }
});

// ============================================================
// 初始化
// ============================================================
loadData().then(render).catch(err => {
  console.error('[摆了] popup load error:', err);
  DOM.loading.textContent = '加载失败，请刷新';
});
