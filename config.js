// ============================================================
// config.js — 摆了扩展全局配置
// ============================================================

// ---------- 计算常量 ----------
const LEARN_OFFSET = 0.35;       // 每分钟学习扣除的摆烂分钟数
const NOTIFY_THRESHOLD = 30;     // 连续摆烂多少分钟触发通知
const TICK_INTERVAL_MIN = 1;     // alarm 触发间隔（分钟）
const CONTENT_REPORT_SEC = 5;    // content.js 上报间隔（秒）
const MAX_RECORD_DAYS = 14;      // 保留明细记录天数

// ---------- 段位表 ----------
// 区间采用左闭右开 [min, max)，单位：分钟
const LEVELS = [
  { level: 1, name: '青铜咸鱼',          min: 0,      max: 300,     color: '#A8A08C', rainbow: false },
  { level: 2, name: '白银躺平',          min: 300,    max: 1200,    color: '#B8D4E8', rainbow: false },
  { level: 3, name: '黄金废物',          min: 1200,   max: 3000,    color: '#F5C842', rainbow: false },
  { level: 4, name: '铂金烂泥',          min: 3000,   max: 6000,    color: '#A8E8F0', rainbow: false },
  { level: 5, name: '钻石懒癌',          min: 6000,   max: 12000,   color: '#B86FFF', rainbow: false },
  { level: 6, name: '王者摆子',          min: 12000,  max: 30000,   color: '#FF4444', rainbow: false },
  { level: 7, name: '〔混沌〕摆烂神·弑天', min: 30000,  max: Infinity, color: null,     rainbow: true  },
];

/**
 * 根据累计摆烂分钟数返回对应段位对象
 * @param {number} totalMin
 * @returns {object} level 对象
 */
function getLevelInfo(totalMin) {
  const m = Math.max(0, totalMin);
  for (let i = LEVELS.length - 1; i >= 0; i--) {
    if (m >= LEVELS[i].min) return LEVELS[i];
  }
  return LEVELS[0];
}

// ---------- 学习白名单域名 ----------
// 命中即直接归类为 learn，不进入投票
const LEARN_DOMAINS = [
  'github.com',
  'zhihu.com',
  'juejin.cn',
  'stackoverflow.com',
  'developer.mozilla.org',
  'leetcode.cn',
  'leetcode.com',
  'coursera.org',
  'arxiv.org',
  'kaggle.com',
  'medium.com',
  'dev.to',
  'npmjs.com',
  'docs.python.org',
  'developer.chrome.com',
];

// ---------- YouTube 频道白名单 ----------
// 频道名命中即直接归类为 learn
const YOUTUBE_CHANNEL_WHITELIST = [
  'freecodecamp',
  'freeCodeCamp.org',
  'mit opencourseware',
  'traversy media',
  'cs50',
  '3blue1brown',
  'fireship',
  'the coding train',
  'kurzgesagt',
  'khan academy',
  'ted-ed',
  'ted',
  'google developers',
  'microsoft developer',
  'sentdex',
  'corey schafer',
  'tech with tim',
  'programming with mosh',
];

// ---------- B站分区归类 ----------
// learn: 直接学习 | slack: 直接摆了 | vote: 进入标签投票
const BILIBILI_ZONE_MAP = {
  // 学习分区
  '知识': 'learn',
  '科技': 'learn',
  '科学科普': 'learn',
  '社科人文': 'learn',
  '财经商业': 'learn',
  '校园学习': 'learn',
  '职业职场': 'learn',
  // 摆烂分区
  '游戏': 'slack',
  '娱乐': 'slack',
  '动画': 'slack',
  '番剧': 'slack',
  '影视': 'slack',
  '综艺': 'slack',
  // 投票分区
  '生活': 'vote',
  '音乐': 'vote',
  '运动': 'vote',
  '时尚': 'vote',
  '美食': 'vote',
  '汽车': 'vote',
  '鬼畜': 'slack',
};

// ---------- YouTube 分类归类 ----------
const YOUTUBE_CATEGORY_MAP = {
  'education': 'learn',
  'science & technology': 'learn',
  'news & politics': 'learn',
  'gaming': 'slack',
  'entertainment': 'slack',
  'film & animation': 'slack',
  'comedy': 'slack',
  'music': 'vote',
  'sports': 'vote',
  'howto & style': 'vote',
  'travel & events': 'vote',
  'people & blogs': 'vote',
  'pets & animals': 'vote',
};

// ---------- 标签关键词库 ----------
const LEARN_KEYWORDS = [
  // 中文
  '教程', '课程', '讲解', '学习', '考研', '编程', '数学', '物理', '化学',
  '英语', '刷题', '笔记', '干货', '技术', '职场', '面试', '副业', '财经',
  '科普', '实验', '论文', '算法', '语言', '竞赛', '备考', '知识',
  // 英文
  'tutorial', 'course', 'lecture', 'learn', 'study', 'coding',
  'programming', 'math', 'science', 'guide', 'howto', 'explained',
  'education', 'training', 'lesson', 'class', 'workshop', 'bootcamp',
];

const SLACK_KEYWORDS = [
  // 中文
  '搞笑', '整活', '鬼畜', '游戏', '番剧', '动漫', '追剧', '吃播', 'vlog',
  'Vlog', '日常', '开箱', '猎奇', '盘点', '奇葩', '八卦', '追星', '颜值',
  '恶搞', '沙雕', '整蛊', '娱乐', '闲聊', '聊天',
  // 英文
  'funny', 'meme', 'gaming', 'vlog', 'entertainment', 'gameplay',
  'reaction', 'prank', 'challenge', 'fails', 'roast', 'compilation',
  'satisfying', 'asmr', 'mukbang',
];

/**
 * 对一组标签字符串执行投票，返回 'learn' | 'slack' | 'idk'
 * @param {string[]} tags
 * @returns {'learn'|'slack'|'idk'}
 */
function voteTags(tags) {
  let learnScore = 0;
  let slackScore = 0;
  const combined = tags.join(' ').toLowerCase();

  for (const kw of LEARN_KEYWORDS) {
    if (combined.includes(kw.toLowerCase())) learnScore++;
  }
  for (const kw of SLACK_KEYWORDS) {
    if (combined.includes(kw.toLowerCase())) slackScore++;
  }

  if (learnScore > slackScore) return 'learn';
  if (slackScore > learnScore) return 'slack';
  return 'idk';
}

/**
 * 判断域名是否在学习白名单中
 * @param {string} hostname  e.g. "github.com"
 * @returns {boolean}
 */
function isLearnDomain(hostname) {
  return LEARN_DOMAINS.some(d => hostname === d || hostname.endsWith('.' + d));
}

/**
 * 判断 YouTube 频道名是否在白名单
 * @param {string} channelName
 * @returns {boolean}
 */
function isWhitelistChannel(channelName) {
  const lower = channelName.toLowerCase().trim();
  return YOUTUBE_CHANNEL_WHITELIST.some(c => lower === c.toLowerCase());
}

// 显式挂载到全局（兼容 Content Script 隔离环境）
Object.assign(self, {
  LEARN_OFFSET, NOTIFY_THRESHOLD, TICK_INTERVAL_MIN,
  CONTENT_REPORT_SEC, MAX_RECORD_DAYS,
  LEVELS, getLevelInfo,
  LEARN_DOMAINS, YOUTUBE_CHANNEL_WHITELIST,
  BILIBILI_ZONE_MAP, YOUTUBE_CATEGORY_MAP,
  LEARN_KEYWORDS, SLACK_KEYWORDS,
  voteTags, isLearnDomain, isWhitelistChannel,
});
