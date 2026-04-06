# 摆了 · Chrome 扩展设计文档

> 版本：v1.0 · 2026-03-02

---

## 一、产品概述

**摆了** 是一个 Chrome 扩展，自动检测用户在 B站 / YouTube 上的行为，将时间自动分类为「摆了 / 在学 / 不好说」，并通过游戏化段位系统给用户「施压 + 娱乐」的双重体验。

### 核心原则
- **零手动记录**：用户不需要主动操作，全程自动检测
- **本地存储**：所有数据存在 `chrome.storage.local`，不上传服务器
- **游戏化激励**：段位系统让摆烂变得「有代价也有乐趣」
- **毒舌但不伤人**：嘲讽行为，不否定人格

### v1 范围（强约束）
- 仅支持 `bilibili.com` 与 `youtube.com` 视频页计时
- 仅统计「前台激活标签页 + 窗口聚焦 + 页面可见」时长
- 所有时间单位统一为「分钟」，存储为数字（可含小数）
- v1 不做云同步、不做账号系统、不上传任何行为数据

---

## 二、文件结构

```
extension/
├── manifest.json        # 扩展配置 (Manifest V3)
├── config.js            # 常量：白名单、关键词库、段位表
├── background.js        # Service Worker：计时、段位计算、badge、通知
├── content.js           # 内容脚本：检测 B站/YouTube 页面类型
├── popup.html           # 弹窗 HTML（像素游戏风）
├── popup.css            # 弹窗样式
├── popup.js             # 弹窗逻辑：读取数据、渲染UI、修正标签
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## 三、判断逻辑

### 3.1 整体流程

```
Step 1：域名判断
  命中学习白名单域名（GitHub / 知乎 / 掘金等）→ 直接「学习」✅
  YouTube 频道名命中白名单                    → 直接「学习」✅

Step 2：B站 / YouTube 分区判断
  游戏 / 娱乐 / 动画 / 番剧 / 影视           → 直接「摆了」❌
  知识 / 科技                                → 进入标签投票 👇

Step 3：标签投票
  遍历视频所有标签：
    命中学习关键词 → learnScore +1
    命中娱乐关键词 → slackScore +1

  learnScore > slackScore → 「学习」✅
  slackScore > learnScore → 「摆了」❌
  相等 or 都是 0          → 「不好说」🤔

Step 4：兜底规则
  知识区 / 科技区 且 结果是「不好说」→ 升级为「学习」✅
```

### 3.6 判定优先级（强制）

同一时刻只允许一个最终分类，按以下顺序短路：

1. 域名学习白名单命中 -> `learn`
2. YouTube 频道白名单命中 -> `learn`
3. 分区命中强学习/强摆烂 -> `learn/slack`
4. 标签投票 -> `learn/slack/idk`
5. 知识/科技兜底 -> `learn`

### 3.7 解析失败兜底

- 无法读取分区、标签、频道名时，返回 `idk`
- 非视频页（首页、搜索页、频道页）不计时
- 页面信息结构变化导致解析失败时，`content.js` 只上报 `idk`，不抛异常中断

### 3.2 B站分区归类表

| 分区 | 归类 |
|------|------|
| 知识·科学科普 | ✅ 学习 |
| 知识·社科人文 | ✅ 学习 |
| 知识·财经商业 | ✅ 学习 |
| 知识·校园学习 | ✅ 学习 |
| 知识·职业职场 | ✅ 学习 |
| 科技区 | ✅ 学习 |
| 游戏区 | ❌ 摆了 |
| 娱乐区 | ❌ 摆了 |
| 动画区 | ❌ 摆了 |
| 番剧区 | ❌ 摆了 |
| 影视区 | ❌ 摆了 |
| 生活区 | 🤔 进入标签投票 |
| 音乐区 | 🤔 进入标签投票 |
| 运动区 | 🤔 进入标签投票 |

### 3.3 YouTube 分区归类表

| 分类 | 归类 |
|------|------|
| Education | ✅ 学习 |
| Science & Technology | ✅ 学习 |
| News & Politics | ✅ 学习 |
| Gaming | ❌ 摆了 |
| Entertainment | ❌ 摆了 |
| Film & Animation | ❌ 摆了 |
| Music | 🤔 进入标签投票 |
| Sports | 🤔 进入标签投票 |
| Howto & Style | 🤔 进入标签投票 |

### 3.4 标签关键词库

**学习关键词（learnScore +1）：**
```
中文：教程、课程、讲解、学习、考研、编程、数学、物理、化学、
      英语、刷题、笔记、干货、技术、职场、面试、副业、财经、
      科普、实验、论文

英文：tutorial、course、lecture、learn、study、coding、
      programming、math、science、guide、howto、explained、
      education、training
```

**娱乐关键词（slackScore +1）：**
```
中文：搞笑、整活、鬼畜、游戏、番剧、动漫、追剧、吃播、Vlog、
      日常、开箱、猎奇、盘点、奇葩、八卦、追星、颜值

英文：funny、meme、gaming、vlog、entertainment、gameplay、
      reaction、prank、challenge、fails
```

### 3.5 YouTube 频道白名单（初始）

```
freeCodeCamp
MIT OpenCourseWare
Traversy Media
CS50
3Blue1Brown
Fireship
The Coding Train
Kurzgesagt
Khan Academy
TED-Ed
```

---

## 四、数据计算规则

| 状态 | 段位累计时长影响 |
|------|----------------|
| 摆了 | +1 min / min |
| 学习 | -0.35 min / min |
| 不好说 | 单独记录，**不影响段位** |

> **说明**：「不好说」时间仅供展示，用户可以在 popup 里手动修正为「摆了」或「学习」，修正后按对应规则重新计算。

### 4.1 计算公式（强制）

- 每分钟 tick 只处理当前最终分类：
  - `slack`: `totalSlackMinutes += 1`
  - `learn`: `totalSlackMinutes -= LEARN_OFFSET`（默认 `0.35`）
  - `idk`: `totalSlackMinutes += 0`
- 非负约束：`totalSlackMinutes = max(0, totalSlackMinutes)`
- 段位实时由 `totalSlackMinutes` 映射，不单独作为真值来源

### 4.2 手动修正重算规则（强制）

- 允许修正的记录类型：`idk -> slack`、`idk -> learn`
- 修正采用增量重算（delta）：
  - `idk -> slack`: `totalSlackMinutes += duration`
  - `idk -> learn`: `totalSlackMinutes -= duration * LEARN_OFFSET`
- 修正后再次应用非负约束并重算段位

---

## 五、段位系统

### 5.1 段位表

| 等级 | 段位名 | 累计净摆烂时长 | 颜色 |
|------|--------|--------------|------|
| LV.1 | 青铜咸鱼 | 0 ~ 5h | 🩶 青铜灰 `#A8A08C` |
| LV.2 | 白银躺平 | 5h ~ 20h | 🩵 银白 `#B8D4E8` |
| LV.3 | 黄金废物 | 20h ~ 50h | 💛 金黄 `#F5C842` |
| LV.4 | 铂金烂泥 | 50h ~ 100h | 🩵 铂金蓝 `#A8E8F0` |
| LV.5 | 钻石懒癌 | 100h ~ 200h | 💎 钻石紫 `#B86FFF` |
| LV.6 | 王者摆子 | 200h ~ 500h | ❤️ 王者红 `#FF4444` |
| LV.7 | 〔混沌〕摆烂神·弑天 | 500h+ | 🌈 彩虹渐变 |

### 5.2 段位升降规则

- **升段**：累计净摆烂时长超过下一档门槛 → 自动升段
- **掉段**：学习时长扣除后，累计时长跌破当前档门槛 → 自动掉段
- **段位不清零**：重置当天数据，但累计时长保留

### 5.3 升降级特效

| 场景 | 特效描述 |
|------|---------|
| 🎉 升段 | 紫色粒子爆炸 + 「段位提升！」大字从下弹出 |
| 💔 掉段 | 屏幕震动 + 红色闪烁 + 「段位下降...」灰字淡入 |
| 🌟 首次达到 LV.7 | 彩虹全屏特效 + 「〔混沌〕摆烂神·弑天」称号解锁动画 |
| 🌊 连续摆烂30min | Chrome 通知推送，附「其实我在学习」按钮 |

---

## 六、本地数据结构

```js
// chrome.storage.local 存储格式
{
  schemaVersion: 1,
  totalSlackMinutes: 0,        // 累计净摆烂分钟数（用于段位计算）
  level: 1,                    // 缓存字段，实际以 totalSlackMinutes 映射结果为准

  today: {
    date: "2026-03-02",        // 当天日期，跨天自动重置
    slackMin: 0,               // 今日摆了（分钟）
    learnMin: 0,               // 今日在学（分钟）
    idkMin: 0,                 // 今日不好说（分钟，不影响段位）
    records: [
      {
        type: "slack",         // "slack" | "learn" | "idk"
        site: "bilibili.com",
        title: "猫咪合集",
        tags: ["搞笑", "萌宠"],
        start: 1740873600000,  // 时间戳 ms
        duration: 45           // 持续分钟数
      }
    ]
  },

  historyDaily: [
    // 可选：按天聚合历史，避免 records 无限增长
    { date: "2026-03-01", slackMin: 35, learnMin: 20, idkMin: 5 }
  ],

  settings: {
    notifyThreshold: 30,       // 连续摆烂多少分钟触发通知
    maxRecordDays: 14          // records 明细保留天数（默认 14）
  }
}
```

### 6.1 跨天重置策略（强制）

- 不依赖“0点一定唤醒”的假设
- 每次读写前执行 `ensureToday()`：
  1. 比较 `today.date` 与本地当前日期（`YYYY-MM-DD`）
  2. 若不同：先将旧 `today` 聚合写入 `historyDaily`
  3. 初始化新的 `today` 对象
- `chrome.alarms` 只负责驱动 tick，不承担跨天正确性

---

## 七、各文件职责

### `config.js`
- 学习白名单域名列表
- YouTube 频道白名单列表
- B站分区归类映射表
- YouTube 分类归类映射表
- 学习 / 娱乐关键词库
- 段位表（门槛、名称、颜色）
- 常量：`LEARN_OFFSET = 0.35`、`NOTIFY_THRESHOLD = 30`

### `background.js`（Service Worker）
- 监听 `content.js` 发来的页面状态消息
- 每 1 分钟 alarm：更新今日时长 + 累计时长（前提满足计时条件）
- 检测段位变化 → 触发升降级通知
- 更新 badge（显示今日摆烂分钟数）
- 所有写入前执行 `ensureToday()` 懒重置
- 维护连续摆烂计数器（用于触发预警通知）

### `content.js`（注入 B站 / YouTube）
- 每 5 秒检测当前页面状态
- 读取：分区标签 + 视频自定义标签
- 执行标签投票逻辑
- 通过 `chrome.runtime.sendMessage` 发送结果给 background
- 监听 SPA 路由变化（YouTube/B站）并立即上报一次

### `popup.html` + `popup.css` + `popup.js`
- 展示当前段位 + 像素小人（根据等级变换姿势）
- 展示今日三分类时长（摆了 / 在学 / 不好说）
- 展示今日 HP 血条
- 展示像素方块时间线
- 展示记录列表，每条可点击 ✏️ 修正分类
- 「不好说」的记录可修正为「摆了」或「学习」
- 设置项支持调整 `notifyThreshold`

---

## 八、通知设计

| 通知类型 | 触发条件 | 内容 | 操作按钮 |
|---------|---------|------|---------|
| 摆烂预警 | 连续摆烂 ≥ 30min | 「🌊 已经摆了30分钟，继续？」| 「其实我在学习」|
| 段位提升 | 累计时长超过下档门槛 | 「🎉 段位提升！晋升为『XX』」| 无 |
| 段位下降 | 累计时长跌破当前门槛 | 「💔 段位下降，跌落到『XX』」| 无 |

---

## 九、待定事项

- [ ] 图标设计（像素风小人）
- [ ] 是否支持导出历史数据（CSV / JSON）
- [ ] 是否有周/月维度的统计视图
- [ ] 是否支持自定义通知阈值（设置页面）

---

## 十、实现规范（开发版）

### 10.1 计时状态机

`background.js` 维护运行时状态（内存，不落盘）：

```js
{
  activeTabId: null,
  activeWindowFocused: true,
  lastClassifiedState: "idk",   // slack | learn | idk | off
  currentVideoKey: null,        // site + videoId
  currentRecordStartTs: 0,
  continuousSlackMin: 0
}
```

规则：

1. 仅在 `activeTab + windowFocused + pageVisible + isVideoPage` 时进入可计时状态。
2. `alarm` 每分钟触发一次 tick，按最近一次分类结果累计。
3. `currentVideoKey` 或分类变化时，切分 `records`。
4. 标签页切走、窗口失焦、页面隐藏时，状态置为 `off`，停止累计。

### 10.2 去重与反重复计时

- 同时打开多个 B站/YouTube 标签页时，仅统计当前激活标签页。
- 同一分钟内只允许一次有效 tick（基于分钟桶去重）。
- `content.js` 的 5 秒上报只更新“当前分类快照”，不直接写分钟数。

### 10.3 段位区间定义（分钟）

- LV1: `[0, 300)`
- LV2: `[300, 1200)`
- LV3: `[1200, 3000)`
- LV4: `[3000, 6000)`
- LV5: `[6000, 12000)`
- LV6: `[12000, 30000)`
- LV7: `[30000, +inf)`

说明：所有边界采用“左闭右开”，避免 5h/20h 重叠歧义。

### 10.4 通知防抖

- 连续摆烂通知每个连续会话最多触发 1 次。
- 触发后只有在进入 `learn` 或 `off` 并持续 >= 1 分钟后，才允许下一次连续摆烂通知。
- 升降段通知仅在段位变化瞬间触发，不重复推送同级通知。

### 10.5 错误处理

- DOM 解析错误、消息发送失败、存储写入失败均不得导致 service worker 崩溃。
- 所有异常记录到 `console.warn`，并回退为 `idk/off`。
- 任何异常情况下不得写入负数时长。

---

## 十一、验收用例（最小集）

1. 单标签连续观看娱乐视频 10 分钟：`today.slackMin +10`，`totalSlackMinutes +10`。
2. 单标签连续观看学习视频 10 分钟：`today.learnMin +10`，`totalSlackMinutes -3.5`（并 clamp 到 >=0）。
3. 浏览器失焦 5 分钟后回到视频页：失焦期间不累计。
4. 同时开两个视频标签，来回切换：任一时刻仅一个标签累计。
5. 23:59 到 00:01 跨天：自动归档上一天并初始化新 `today`。
6. `idk` 记录修正为 `learn`：`totalSlackMinutes` 按 delta 下降，段位同步更新。
7. 连续摆烂达到阈值触发通知后继续摆烂：本会话不重复通知。
