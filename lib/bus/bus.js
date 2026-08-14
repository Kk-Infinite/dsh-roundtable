/**
 * 圆桌总线:发言入队(楼层/时间戳)→ 存储追加 → SSE 广播 → 通知参会人。
 * @module dsh-roundtable/bus/bus
 */
import { parseMentions, validateText, KIND_SPEECH, KIND_SYSTEM } from '../protocol.js';
import { findSeatBySessionId, findSeatById } from '../meeting/roster.js';
import { RateLimiter } from './throttle.js';

export class RoundTableBus {
  /**
   * @param ctx cordis 上下文
   * @param store RoundTableStore
   * @param deliverer Deliverer
   * @param sseHub SseHub
   * @param config 插件配置
   * @param meetingService MeetingService(校验/取快照)
   */
  constructor(ctx, store, deliverer, sseHub, config, meetingService) {
    this.ctx = ctx;
    this.store = store;
    this.deliverer = deliverer;
    this.sseHub = sseHub;
    this.config = config;
    this.meetingService = meetingService;
    this.rateLimiter = new RateLimiter(config.maxRatePerMinute);
  }

  /** 参会 AI 发言(roundtable_post 工具调用入口) */
  async post(meetingId, sessionId, text) {
    const entry = this.meetingService.meetings.get(meetingId);
    if (!entry) throw new Error(`roundtable_post: 会议 ${meetingId} 不存在或不在本进程运行`);
    const snapshot = entry.snapshot;
    if (snapshot.status !== 'discussing') throw new Error('roundtable_post: 会议已结束,不能再发言');
    const seat = findSeatBySessionId(snapshot.seats, sessionId);
    if (!seat) throw new Error('roundtable_post: 你不是本会议参会人(或已退席)');

    const check = validateText(text, this.config.maxMessageLength);
    if (!check.ok) throw new Error(`roundtable_post: ${check.error}`);

    if (!this.rateLimiter.allow(`${meetingId}:${seat.seatId}`)) {
      throw new Error(`roundtable_post: 发言过于频繁(上限 ${this.config.maxRatePerMinute} 条/分钟)`);
    }

    const msg = this.#assign(snapshot, seat, KIND_SPEECH, text);
    await this.#publish(entry, msg);
    return { floor: msg.floor, ts: msg.ts, mentions: msg.mentions };
  }

  /** 会议结束时丢弃该会议积压的合并投递(结束系统消息另行投递) */
  discardPending(meetingId) {
    this.deliverer.discardMeeting(meetingId);
  }

  /** 系统消息(会议开始/结束),通知全体 */
  async postSystem(meetingId, text) {
    const entry = this.meetingService.meetings.get(meetingId);
    if (!entry) return;
    const msg = this.#assign(entry.snapshot, { seatId: 'System', label: '系统' }, KIND_SYSTEM, text);
    await this.#publish(entry, msg, true);
    return msg;
  }

  /** 人类发言(UI composer POST 入口) */
  async postHuman(meetingId, text) {
    const entry = this.meetingService.meetings.get(meetingId);
    if (!entry) throw new Error(`圆桌: 会议 ${meetingId} 不存在或不在本进程运行`);
    const snapshot = entry.snapshot;
    if (snapshot.status !== 'discussing') throw new Error('圆桌: 会议已结束,不能再发言');
    const seat = findSeatById(snapshot.seats, 'Human');
    if (!seat || !seat.active) throw new Error('圆桌: 人类席位不可用');
    const check = validateText(text, this.config.maxMessageLength);
    if (!check.ok) throw new Error(check.error);
    const msg = this.#assign(snapshot, seat, KIND_SPEECH, text);
    await this.#publish(entry, msg);
    return { floor: msg.floor, ts: msg.ts };
  }

  /** 分配楼层/时间戳(同步自增,天然无并发重号) */
  #assign(snapshot, seat, kind, text) {
    const msg = {
      meetingId: snapshot.meetingId,
      floor: snapshot.nextFloor++,
      ts: Date.now(),
      from: { seatId: seat.seatId, sessionId: seat.sessionId, label: seat.label },
      kind,
      text,
      mentions: kind === KIND_SPEECH ? parseMentions(text, snapshot.seats.map((s) => s.seatId)) : []
    };
    return msg;
  }

  /** 发布:存储追加 → 运行期快照同步 → SSE 广播 → 投递通知 */
  async #publish(entry, msg, notifyAll = false) {
    await this.store.appendMessage(entry.snapshot.meetingId, msg);
    // 同步运行期快照(与存储一致),供 roundtable_state 查询与摘要投递读取
    const snapshot = entry.snapshot;
    snapshot.floors.push(msg);
    snapshot.stats.messageCount += 1;
    snapshot.stats.perSeat[msg.from.seatId] = (snapshot.stats.perSeat[msg.from.seatId] ?? 0) + 1;
    this.sseHub.broadcast(msg);
    if (notifyAll) {
      this.deliverer.scheduleAll(entry.snapshot, msg);
    } else {
      this.deliverer.schedule(entry.snapshot, msg);
    }
    this.ctx.logger.info(`[roundtable] ${msg.meetingId} 第${msg.floor}楼 ${msg.from.seatId}: ${msg.text.slice(0, 40)}`);
  }
}
