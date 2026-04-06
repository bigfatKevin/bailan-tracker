// ============================================================
// content.js — B站 / YouTube 页面检测
// 注入到 bilibili.com 和 youtube.com
// ============================================================

(function () {
  'use strict';

  // config.js 已通过 manifest content_scripts 先于本文件加载
  // 此处直接使用全局变量

  // ---------- 状态缓存 ----------
  let lastVideoKey = null;
  let lastClassified = 'idk';

  // ---------- 工具 ----------
  function getSite() {
    return location.hostname.replace('www.', '');
  }

  function isVideoPage() {
    const host = getSite();
    if (host.includes('bilibili.com')) {
      return /^\/video\//.test(location.pathname);
    }
    if (host.includes('youtube.com')) {
      return location.pathname === '/watch';
    }
    return false;
  }

  function getVideoId() {
    const host = getSite();
    if (host.includes('bilibili.com')) {
      const m = location.pathname.match(/\/video\/(BV\w+|av\d+)/i);
      return m ? m[1] : null;
    }
    if (host.includes('youtube.com')) {
      return new URLSearchParams(location.search).get('v');
    }
    return null;
  }

  // ============================================================
  // B站 解析
  // ============================================================
  function parseBilibili() {
    try {
      // 视频标题
      const title =
        document.querySelector('.video-title, h1.title, #title')?.textContent?.trim() || '';

      // 分区（面包屑导航）
      const zoneParts = [];
      document.querySelectorAll('.up-panel-container, .channel a, .v-breadcrumb a').forEach(el => {
        const t = el.textContent.trim();
        if (t) zoneParts.push(t);
      });
      // 备用：页面 meta
      const zoneMeta = document.querySelector('meta[itemprop="genre"]')?.content?.trim() || '';
      if (zoneMeta) zoneParts.push(zoneMeta);

      // 视频标签
      const tags = [];
      document.querySelectorAll('.tag-item, .tag, .video-tag-container .tag').forEach(el => {
        const t = el.textContent.trim();
        if (t) tags.push(t);
      });

      return { title, zoneParts, tags };
    } catch (e) {
      console.warn('[摆了] parseBilibili error:', e);
      return null;
    }
  }

  function classifyBilibili() {
    const parsed = parseBilibili();
    if (!parsed) return { classified: 'idk', title: '', tags: [] };

    const { title, zoneParts, tags } = parsed;

    // Step 1：分区直接判断
    for (const zone of zoneParts) {
      for (const [key, result] of Object.entries(BILIBILI_ZONE_MAP)) {
        if (zone.includes(key)) {
          if (result === 'learn') {
            // 知识/科技区：进入标签投票，兜底为 learn
            const voteResult = voteTags([title, ...tags]);
            return {
              classified: voteResult === 'slack' ? 'slack' : 'learn',
              title,
              tags,
            };
          }
          if (result === 'slack') {
            return { classified: 'slack', title, tags };
          }
          if (result === 'vote') {
            break; // 进入下面的投票
          }
        }
      }
    }

    // Step 2：标签投票
    const voteResult = voteTags([title, ...tags]);
    return { classified: voteResult, title, tags };
  }

  // ============================================================
  // YouTube 解析
  // ============================================================
  function parseYouTube() {
    try {
      const title =
        document.querySelector('h1.ytd-video-primary-info-renderer, h1.title, yt-formatted-string.ytd-video-primary-info-renderer')
          ?.textContent?.trim() || '';

      const channelName =
        document.querySelector(
          '#channel-name a, ytd-channel-name a, #owner #channel-name a'
        )?.textContent?.trim() || '';

      // 播放列表名
      const playlistName =
        document.querySelector('#playlist-header-title, ytd-playlist-panel-renderer #title')
          ?.textContent?.trim() || '';

      // 视频描述前100字（用于关键词辅助）
      const descSnippet =
        document.querySelector('#description-inline-expander, ytd-text-inline-expander')
          ?.textContent?.slice(0, 100) || '';

      return { title, channelName, playlistName, descSnippet };
    } catch (e) {
      console.warn('[摆了] parseYouTube error:', e);
      return null;
    }
  }

  function classifyYouTube() {
    const parsed = parseYouTube();
    if (!parsed) return { classified: 'idk', title: '', tags: [] };

    const { title, channelName, playlistName, descSnippet } = parsed;
    const tags = [title, playlistName, descSnippet].filter(Boolean);

    // Step 1：频道白名单
    if (channelName && isWhitelistChannel(channelName)) {
      return { classified: 'learn', title, tags };
    }

    // Step 2：播放列表名关键词投票（Y2 方案）
    const playlistVote = voteTags([playlistName]);

    // Step 3：标题 + 描述标签投票
    const contentVote = voteTags(tags);

    // 综合：播放列表优先，否则看内容
    let classified = 'idk';
    if (playlistVote !== 'idk') {
      classified = playlistVote;
    } else {
      classified = contentVote;
    }

    return { classified, title, tags };
  }

  // ============================================================
  // 主检测函数
  // ============================================================
  function detect() {
    try {
      if (!isVideoPage()) {
        sendState({ classified: 'off', isVideoPage: false });
        return;
      }

      const site = getSite();
      const videoId = getVideoId();
      const videoKey = videoId ? `${site}::${videoId}` : null;

      // Step 0：学习白名单域名（content.js 运行在 B站/YT，此处给其他白名单域名留接口）
      if (isLearnDomain(location.hostname)) {
        sendState({ classified: 'learn', isVideoPage: true, videoKey, site, title: '', tags: [] });
        return;
      }

      let result;
      if (site.includes('bilibili.com')) {
        result = classifyBilibili();
      } else if (site.includes('youtube.com')) {
        result = classifyYouTube();
      } else {
        result = { classified: 'idk', title: '', tags: [] };
      }

      lastClassified = result.classified;
      lastVideoKey = videoKey;

      sendState({
        classified: result.classified,
        isVideoPage: true,
        videoKey,
        site,
        title: result.title,
        tags: result.tags,
      });
    } catch (e) {
      console.warn('[摆了] detect error:', e);
      sendState({ classified: 'idk', isVideoPage: false });
    }
  }

  function sendState(payload) {
    try {
      chrome.runtime.sendMessage({ type: 'PAGE_STATE', ...payload });
    } catch (e) {
      // 扩展可能已卸载，静默忽略
    }
  }

  // ============================================================
  // SPA 路由变化监听（YouTube / B站 都是 SPA）
  // ============================================================
  let lastUrl = location.href;

  const observer = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      // URL 变化后稍等 DOM 渲染
      setTimeout(detect, 800);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // ============================================================
  // 定期上报（每 5 秒）
  // ============================================================
  detect(); // 立即执行一次
  setInterval(detect, (typeof CONTENT_REPORT_SEC !== 'undefined' ? CONTENT_REPORT_SEC : 5) * 1000);

  // 页面可见性变化
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      sendState({ classified: 'off', isVideoPage: false });
    } else {
      detect();
    }
  });
})();
