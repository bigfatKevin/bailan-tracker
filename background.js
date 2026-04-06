// ============================================================
// background.js — Service Worker 核心引擎
// ============================================================

// 加载全局配置（Service Worker 中用 importScripts）
importScripts('./config.js');

// ---------- 运行时状态（内存，不落盘）----------
const rt = {
  activeTabId: null,
  activeWindowFocused: true,
  lastClassifiedState: 'idk',   // 'slack' | 'learn' | 'idk' | 'off'
  currentVideoKey: null,         // `${site}::${videoId}`
  currentRecordStartTs: 0,
  continuousSlackMin: 0,
  notifiedThisSession: false,    // 本连续摆烂会话是否已通知
  lastTickBucket: null,          // 分钟桶去重：'YYYY-MM-DD HH:mm'
};

// ============================================================
// 初始化
// ============================================================
chrome.runtime.onInstalled.addListener(async () => {
  await initStorage();//检查硬盘上是否存在数据，如无则初始化数据；反之则继续使用现有数据，避免误清用户数据
  chrome.alarms.create('tick', { periodInMinutes: TICK_INTERVAL_MIN });
});

chrome.runtime.onStartup.addListener(async () => {
  await initStorage();
  chrome.alarms.create('tick', { periodInMinutes: TICK_INTERVAL_MIN });
});

async function initStorage() {
  const data = await storage.get();
  if (!data.schemaVersion) {
    await storage.set({
      schemaVersion: 1,
      totalSlackMinutes: 0,
      level: 1,
      today: makeEmptyToday(),
      historyDaily: [],
      settings: {
        notifyThreshold: NOTIFY_THRESHOLD,
        maxRecordDays: MAX_RECORD_DAYS,
      },
    });
  }
}

// ============================================================
// storage 工具
// ============================================================
const storage = {
  async get() {
    return new Promise(resolve =>
      chrome.storage.local.get(null, d => resolve(d || {}))
    );
  },
  async set(data) {
    return new Promise(resolve =>
      chrome.storage.local.set(data, resolve)
    );
  },
  async update(fn) {
    const data = await this.get();
    const updated = fn(data);
    await this.set(updated);
    return updated;
  },
};

// ============================================================
// 跨天重置
// ============================================================
function todayStr() {
  return new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'
}

function makeEmptyToday() {
  return { date: todayStr(), slackMin: 0, learnMin: 0, idkMin: 0, records: [] };
}

async function ensureToday(data) {
  if (data.today?.date === todayStr()) return data;

  // 归档旧 today
  if (data.today?.date) {
    const hist = data.historyDaily || [];
    hist.push({
      date: data.today.date,
      slackMin: data.today.slackMin,
      learnMin: data.today.learnMin,
      idkMin: data.today.idkMin,
    });
    // 只保留最近 maxRecordDays 天
    const maxDays = data.settings?.maxRecordDays ?? MAX_RECORD_DAYS;
    data.historyDaily = hist.slice(-maxDays);
  }

  data.today = makeEmptyToday();
  return data;
}

// ============================================================
// alarm tick
// ============================================================
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== 'tick') return;

  // 分钟桶去重
  const bucket = new Date().toISOString().slice(0, 16); // 'YYYY-MM-DDTHH:mm'
  if (rt.lastTickBucket === bucket) return;
  rt.lastTickBucket = bucket;

  const state = rt.lastClassifiedState;
  if (state === 'off' || state === 'idk') {
    // idk 不计入段位；off 停止计时
    if (state === 'off') return;
    // idk：只累加 idkMin，不影响 totalSlackMinutes
    await storage.update(data => {
      data = Object.assign({}, data);
      data = ensureTodaySync(data);
      data.today.idkMin = (data.today.idkMin || 0) + TICK_INTERVAL_MIN;
      return data;
    });
    updateBadge();
    return;
  }

  await storage.update(data => {
    data = ensureTodaySync(data);

    if (state === 'slack') {
      data.today.slackMin = (data.today.slackMin || 0) + TICK_INTERVAL_MIN;
      data.totalSlackMinutes = (data.totalSlackMinutes || 0) + TICK_INTERVAL_MIN;
      rt.continuousSlackMin += TICK_INTERVAL_MIN;
    } else if (state === 'learn') {
      data.today.learnMin = (data.today.learnMin || 0) + TICK_INTERVAL_MIN;
      data.totalSlackMinutes = Math.max(
        0,
        (data.totalSlackMinutes || 0) - LEARN_OFFSET * TICK_INTERVAL_MIN
      );
      // 进入学习状态重置连续摆烂会话
      rt.continuousSlackMin = 0;
      rt.notifiedThisSession = false;
    }

    // 更新段位缓存
    const newLevel = getLevelInfo(data.totalSlackMinutes);
    const oldLevel = data.level || 1;
    data.level = newLevel.level;

    // 触发升降级通知
    if (newLevel.level !== oldLevel) {
      sendLevelChangeNotification(newLevel, oldLevel);
    }

    return data;
  });

  // 连续摆烂预警
  if (state === 'slack') {
    const threshold = await getNotifyThreshold();
    if (rt.continuousSlackMin >= threshold && !rt.notifiedThisSession) {
      rt.notifiedThisSession = true;
      sendSlackWarningNotification(rt.continuousSlackMin);
    }
  }

  updateBadge();
});

// 同步版 ensureToday（用于 update 回调内）
function ensureTodaySync(data) {
  if (data.today?.date === todayStr()) return data;
  if (data.today?.date) {
    const hist = data.historyDaily || [];
    hist.push({
      date: data.today.date,
      slackMin: data.today.slackMin,
      learnMin: data.today.learnMin,
      idkMin: data.today.idkMin,
    });
    const maxDays = data.settings?.maxRecordDays ?? MAX_RECORD_DAYS;
    data.historyDaily = hist.slice(-maxDays);
  }
  data.today = makeEmptyToday();
  return data;
}

// ============================================================
// badge 更新
// ============================================================
async function updateBadge() {
  try {
    const data = await storage.get();
    const slackMin = Math.round(data.today?.slackMin || 0);
    const text = slackMin > 0 ? String(slackMin) : '';
    const level = getLevelInfo(data.totalSlackMinutes || 0);
    const color = level.rainbow ? '#FF4444' : (level.color || '#A8A08C');
    chrome.action.setBadgeText({ text });
    chrome.action.setBadgeBackgroundColor({ color });
  } catch (e) {
    console.warn('[摆了] updateBadge error:', e);
  }
}

// ============================================================
// 通知
// ============================================================
async function getNotifyThreshold() {
  const data = await storage.get();
  return data.settings?.notifyThreshold ?? NOTIFY_THRESHOLD;
}

function sendSlackWarningNotification(minutes) {
  try {
    chrome.notifications.create('slack-warning', {
      type: 'basic',
      iconUrl: 'icons/icon48.png',
      title: '🌊 摆了提醒',
      message: `已经连续摆了 ${Math.round(minutes)} 分钟了，你是 B站 股东吗？`,
      buttons: [{ title: '其实我在学习' }],
      priority: 1,
    });
  } catch (e) {
    console.warn('[摆了] notification error:', e);
  }
}

function sendLevelChangeNotification(newLevel, oldLevel) {
  try {
    const isUp = newLevel.level > oldLevel;
    const title = isUp ? '🎉 段位提升！' : '💔 段位下降...';
    const message = isUp
      ? `恭喜晋升为「${newLevel.name}」，摆烂之路越走越远`
      : `跌落到「${newLevel.name}」，要不要收收心？`;
    chrome.notifications.create(`level-change-${Date.now()}`, {
      type: 'basic',
      iconUrl: 'icons/icon48.png',
      title,
      message,
      priority: 2,
    });
  } catch (e) {
    console.warn('[摆了] level notification error:', e);
  }
}

// 「其实我在学习」按钮点击
chrome.notifications.onButtonClicked.addListener(async (notifId, btnIdx) => {
  if (notifId === 'slack-warning' && btnIdx === 0) {
    // 手动覆盖当前状态为 learn，重置连续计数
    rt.lastClassifiedState = 'learn';
    rt.continuousSlackMin = 0;
    rt.notifiedThisSession = false;
    chrome.notifications.clear(notifId);
  }
});

// ============================================================
// 监听 content.js 消息
// ============================================================
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type !== 'PAGE_STATE') return;

  const tabId = sender.tab?.id;

  // 只处理当前激活标签页
  if (tabId !== rt.activeTabId) return;

  const { classified, videoKey, isVideoPage, title, tags, site } = msg;

  if (!isVideoPage) {
    rt.lastClassifiedState = 'off';
    return;
  }

  // 视频切换：切分 record
  if (videoKey && videoKey !== rt.currentVideoKey) {
    finalizeCurrentRecord(site, title, tags);
    rt.currentVideoKey = videoKey;
    rt.currentRecordStartTs = Date.now();
    rt.lastClassifiedState = classified;
  } else {
    rt.lastClassifiedState = classified;
  }

  // 进入学习状态重置通知会话
  if (classified === 'learn' || classified === 'off') {
    rt.continuousSlackMin = 0;
    rt.notifiedThisSession = false;
  }
});

// 切分并保存当前 record
async function finalizeCurrentRecord(site, title, tags) {
  if (!rt.currentRecordStartTs || !rt.currentVideoKey) return;
  const duration = (Date.now() - rt.currentRecordStartTs) / 60000; // 转分钟
  if (duration < 0.1) return; // 不到 6 秒忽略

  try {
    await storage.update(data => {
      data = ensureTodaySync(data);
      data.today.records = data.today.records || [];
      data.today.records.push({
        type: rt.lastClassifiedState === 'off' ? 'idk' : rt.lastClassifiedState,
        site: site || '',
        title: title || '',
        tags: tags || [],
        start: rt.currentRecordStartTs,
        duration: Math.round(duration * 10) / 10,
      });
      return data;
    });
  } catch (e) {
    console.warn('[摆了] finalizeCurrentRecord error:', e);
  }
}

// ============================================================
// 标签页 / 窗口焦点监听
// ============================================================
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  rt.activeTabId = tabId;
  // 非视频页则停止计时（content.js 会在下次上报时更新状态）
});

chrome.windows.onFocusChanged.addListener(windowId => {
  rt.activeWindowFocused = windowId !== chrome.windows.WINDOW_ID_NONE;
  if (!rt.activeWindowFocused) {
    rt.lastClassifiedState = 'off';
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  if (tabId === rt.activeTabId) {
    rt.lastClassifiedState = 'off';
    rt.activeTabId = null;
  }
});

// ============================================================
// popup 请求：手动修正 idk 记录
// ============================================================
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'CORRECT_RECORD') return;

  const { recordIndex, newType } = msg; // newType: 'slack' | 'learn'

  storage.update(data => {
    data = ensureTodaySync(data);
    const rec = data.today.records?.[recordIndex];
    if (!rec || rec.type !== 'idk') return data;

    // delta 重算
    if (newType === 'slack') {
      data.totalSlackMinutes = (data.totalSlackMinutes || 0) + rec.duration;
      data.today.idkMin = Math.max(0, (data.today.idkMin || 0) - rec.duration);
      data.today.slackMin = (data.today.slackMin || 0) + rec.duration;
    } else if (newType === 'learn') {
      data.totalSlackMinutes = Math.max(
        0,
        (data.totalSlackMinutes || 0) - rec.duration * LEARN_OFFSET
      );
      data.today.idkMin = Math.max(0, (data.today.idkMin || 0) - rec.duration);
      data.today.learnMin = (data.today.learnMin || 0) + rec.duration;
    }

    rec.type = newType;

    // 重算段位
    const newLevel = getLevelInfo(data.totalSlackMinutes);
    const oldLevel = data.level || 1;
    if (newLevel.level !== oldLevel) {
      sendLevelChangeNotification(newLevel, oldLevel);
    }
    data.level = newLevel.level;

    return data;
  }).then(updated => {
    updateBadge();
    sendResponse({ ok: true, data: updated });
  }).catch(e => {
    console.warn('[摆了] CORRECT_RECORD error:', e);
    sendResponse({ ok: false });
  });

  return true; // 保持消息通道开放
});
