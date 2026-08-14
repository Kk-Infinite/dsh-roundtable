/**
 * 纯函数协议层:消息结构、格式头、@解析、摘要构造、文本校验。
 * 零 DSH 依赖,可独立单测。
 * @module dsh-roundtable/protocol
 */

/** 圆桌消息来源 kind(随 followup 的 source 持久化,标记"这条来自圆桌") */
export const ROUNDTABLE_SOURCE_KIND = 'roundtable';

/** 消息 kind */
export const KIND_SPEECH = 'speech';
export const KIND_SYSTEM = 'system';
export const KIND_CONTROL = 'control';

/**
 * 解析文本中的 @提及。只认 @ + 已知 seatId 精确匹配,不猜测。
 * @param text 发言文本
 * @param seatIds 在席席位集合
 * @returns 被提及的 seatId 列表(去重、按出现顺序)
 */
export function parseMentions(text, seatIds) {
  const set = new Set(seatIds);
  const out = [];
  const seen = new Set();
  const re = /@([A-Za-z0-9_-]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const id = m[1];
    if (set.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** 校验发言文本长度。 */
export function validateText(text, maxLength) {
  if (typeof text !== 'string' || text.trim().length === 0) {
    return { ok: false, error: '发言内容不能为空' };
  }
  if (text.length > maxLength) {
    return { ok: false, error: `发言超过长度上限(${maxLength} 字符),请精简或分两条` };
  }
  return { ok: true };
}

/** 格式化为 HH:mm:ss。 */
export function formatTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * 单条圆桌消息的投递文本(带固定格式头,让 AI 明确这是公开广播)。
 */
export function formatFloorMessage(msg) {
  const head = `〔圆桌会议〕${msg.meetingId} 第${msg.floor}楼 ${formatTime(msg.ts)} 来自 ${msg.from.seatId}(${msg.from.label}):`;
  const note = '[说明] 这是圆桌公开消息,圆桌上所有人可见;回复请用 roundtable_post 发到圆桌,或对某席位用私信通道单独沟通。';
  return `${head}\n${msg.text}\n\n${note}`;
}

/**
 * 构造合并投递的摘要文本:新消息若干条 + 最近 N 楼历史回顾。
 * @param meetingId 会议 ID
 * @param fresh 投递窗口内到达的新消息(按楼层升序)
 * @param digest 历史回顾楼层(按楼层升序,最近 N 条)
 */
export function buildDigestText(meetingId, fresh, digest) {
  const lines = [];
  lines.push(`〔圆桌会议·摘要〕(会议 ${meetingId})`);
  lines.push(`新消息 ${fresh.length} 条(第 ${fresh[0].floor}–${fresh[fresh.length - 1].floor} 楼):`);
  // @ 与普通消息同等处理:不附加任何插件标注,原样呈现发言文本
  for (const m of fresh) {
    lines.push(`• 第${m.floor}楼 ${m.from.seatId}:${m.text}`);
  }
  if (digest.length > 0) {
    lines.push(`---`);
    lines.push(`[历史回顾(最近${digest.length}楼)]`);
    for (const m of digest) {
      lines.push(`• 第${m.floor}楼 ${m.from.seatId}:${truncate(m.text, 80)}`);
    }
  }
  return lines.join('\n');
}

function truncate(text, n) {
  return text.length <= n ? text : `${text.slice(0, n)}…`;
}

/**
 * 开场简报:给每个参会子代理的初始消息。
 */
export function buildBriefing(meeting) {
  const lines = [];
  lines.push('【圆桌会议·开场简报】');
  lines.push(`会议 ${meeting.meetingId}`);
  lines.push(`议题:${meeting.topic}`);
  lines.push('');
  lines.push('【席位表】');
  for (const s of meeting.seats) {
    lines.push(`- ${s.seatId}(${s.role}): ${s.label}${s.model ? ` [模型:${s.model}]` : ''}`);
  }
  lines.push('');
  lines.push('【圆桌公约】');
  lines.push('- 圆桌会议窗口只记录公开发言。发言 = 调用 roundtable_post 工具把话发到圆桌上。');
  lines.push('- 你收到的、以 〔圆桌会议〕 开头的消息,是公开广播:圆桌上所有人都能看到,不是单独发给你的。');
  lines.push('- 你收到的、以 〔私信〕 开头的消息(或来自 send_message 的消息),只有你和对方可见。');
  lines.push('- 在圆桌上发言时,@某个席位(如 @AI-3)表示"请该席位重点关注",但消息依然全员可见、与普通发言同等投递。');
  lines.push('- 被召回参会的成员:不得再召回/委派自己的子代理,不得开启新的圆桌会议;你的全部能力都用于本次圆桌讨论。');
  lines.push('- 详细的执行过程、工作汇报,请用私聊通道发回给主模型,不要发到圆桌上刷屏。');
  lines.push('- 讨论收敛后,等待主模型的安排。');
  lines.push('');
  lines.push('请开始就议题发表你的看法(用 roundtable_post)。');
  return lines.join('\n');
}

/** 系统消息文本(会议开始/结束)。 */
export function systemMessageText(meeting, kind, extra) {
  if (kind === 'start') {
    return `〔系统〕圆桌会议开始:${meeting.topic}(会议 ${meeting.meetingId},${meeting.seats.filter((s) => s.active).length} 席在席)。请用 roundtable_post 发言。`;
  }
  if (kind === 'end') {
    return `〔系统〕圆桌会议结束(会议 ${meeting.meetingId})。楼层统计:${extra?.floorCount ?? 0} 条。后续任务将由主模型通过私信分配,详细工作请用私聊汇报。`;
  }
  return `〔系统〕${String(extra ?? '')}`;
}
