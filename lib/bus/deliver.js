/**
 * 投递器:把圆桌消息送达参会人。
 * - 子代理:ctx.subagents.followup(内容为 ContentBlock 文本,source 带 roundtable kind)
 * - 主模型:createUserMessage + mainAgent.followup(与 DSH 子代理汇报同构)
 * - 合并窗口:同一参会人在窗口内多条消息合并为摘要(@ 与普通消息同等处理,不特殊投递)
 * - 忙闲感知:投递前检查接收方忙闲——忙则不投递,每 busyPollMs(默认 10s)轮询一次,
 *   空闲后一次性投递;轮询期间新消息合并进同一条摘要;累计 busyMaxCount(默认 20)条
 *   强制投递,不再等待空闲。
 * @module dsh-roundtable/bus/deliver
 */
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { buildDigestText, ROUNDTABLE_SOURCE_KIND } from '../protocol.js';

export class Deliverer {
  /**
   * @param ctx cordis 上下文
   * @param config 插件配置
   * @param resolveMainAgent (meetingId) => Agent|undefined
   * @param getSnapshot (meetingId) => MeetingSnapshot|undefined
   * @param resolveAgent (sessionId) => Agent|undefined 解析任意席位 live Agent(用于忙闲判断)
   */
  constructor(ctx, config, resolveMainAgent, getSnapshot, resolveAgent) {
    this.ctx = ctx;
    this.config = config;
    this.resolveMainAgent = resolveMainAgent;
    this.getSnapshot = getSnapshot;
    this.resolveAgent = resolveAgent ?? (() => undefined);
    /** pending: `${meetingId}:${seatId}` → { seat, msgs: [], timer, pollTimer } */
    this.pending = new Map();
    /** 最近一次投递时间:key → ts(冷却期内视为忙碌,避免逐条涌入) */
    this.lastDeliveredAt = new Map();
  }

  /** 发言后调度投递(排除发言者本人):全部走合并窗口,@ 与普通消息同等处理 */
  schedule(snapshot, msg) {
    const mainAgent = this.resolveMainAgent(snapshot.meetingId);
    if (!mainAgent) return;
    for (const seat of snapshot.seats) {
      if (!seat.active || seat.seatId === msg.from.seatId) continue;
      if (!seat.sessionId) continue; // Human/System 无投递地址
      this.#enqueue(snapshot, seat, msg);
    }
  }

  /** 系统消息:投递给全体在席可投递席位(合并窗口) */
  scheduleAll(snapshot, msg) {
    const mainAgent = this.resolveMainAgent(snapshot.meetingId);
    if (!mainAgent) return;
    for (const seat of snapshot.seats) {
      if (!seat.active || !seat.sessionId) continue;
      this.#enqueue(snapshot, seat, msg);
    }
  }

  /** 会议结束时丢弃该会议所有仍在合并窗口/挂起中的消息,避免结束后补发历史摘要 */
  discardMeeting(meetingId) {
    const prefix = meetingId + ':';
    for (const [key, rec] of this.pending) {
      if (!key.startsWith(prefix)) continue;
      if (rec.timer) clearTimeout(rec.timer);
      if (rec.pollTimer) clearTimeout(rec.pollTimer);
      this.pending.delete(key);
    }
    for (const key of this.lastDeliveredAt.keys()) {
      if (key.startsWith(prefix)) this.lastDeliveredAt.delete(key);
    }
  }

  /**
   * 接收方是否正在忙:
   * 1. live Agent 处于 running 或有排队消息;
   * 2. 距最近一次投递仍在冷却期内(busyPollMs)——即使此刻 status 已 idle,
   *    也视为"仍在处理上一条",避免逐条涌入。
   */
  #isBusy(meetingId, seat) {
    if (!this.config.busyAwareMerge) return false;
    const key = `${meetingId}:${seat.seatId}`;
    const last = this.lastDeliveredAt.get(key);
    if (last !== undefined && Date.now() - last < this.config.busyPollMs) return true;
    const agent = this.#resolveAgentFor(meetingId, seat);
    if (!agent) return false;
    if (agent.status === 'running') return true;
    if (typeof agent.inbox?.hasPending === 'boolean' && agent.inbox.hasPending) return true;
    return false;
  }

  /** 解析席位对应的 live Agent:Main 席位用会议主模型,其余按 sessionId 查注册表 */
  #resolveAgentFor(meetingId, seat) {
    if (seat.role === 'main') return this.resolveMainAgent(meetingId);
    if (!seat.sessionId) return undefined;
    return this.resolveAgent(seat.sessionId);
  }

  #enqueue(snapshot, seat, msg) {
    const key = `${snapshot.meetingId}:${seat.seatId}`;
    let rec = this.pending.get(key);
    if (!rec) {
      rec = { seat, msgs: [], timer: null, pollTimer: null };
      this.pending.set(key, rec);
      this.#armWindow(snapshot.meetingId, rec);
    }
    rec.msgs.push(msg);
    // 达到合并上限:立即强制投递,不再等待窗口/空闲
    if (rec.msgs.length >= this.config.busyMaxCount) {
      this.#release(snapshot.meetingId, rec, true);
    }
  }

  /** (重)设合并窗口定时器(仅首个消息创建时/未挂起时) */
  #armWindow(meetingId, rec) {
    if (rec.timer) clearTimeout(rec.timer);
    rec.timer = setTimeout(() => {
      rec.timer = null;
      this.#release(meetingId, rec, false);
    }, this.config.deliverWindowMs);
    if (typeof rec.timer.unref === 'function') rec.timer.unref();
  }

  /**
   * 统一出口:
   * - 消息达到合并上限(force=true 或累计 ≥ busyMaxCount)→ 立即投递,不管忙闲
   * - 接收方忙 → 挂起,启动轮询(每 busyPollMs 检查一次);期间新消息继续合并
   * - 接收方空闲 → 合并投递
   */
  #release(meetingId, rec, force) {
    const key = `${meetingId}:${rec.seat.seatId}`;
    if (rec.msgs.length === 0) {
      this.pending.delete(key);
      return;
    }
    if (force || rec.msgs.length >= this.config.busyMaxCount) {
      if (rec.timer) clearTimeout(rec.timer);
      if (rec.pollTimer) clearTimeout(rec.pollTimer);
      rec.timer = null;
      rec.pollTimer = null;
      this.pending.delete(key);
      this.#flush(meetingId, rec);
      return;
    }
    if (this.#isBusy(meetingId, rec.seat)) {
      // 忙:挂起轮询,等空闲后投递;期间新消息会合并进 rec
      if (!rec.pollTimer) {
        rec.pollTimer = setTimeout(() => {
          rec.pollTimer = null;
          this.#release(meetingId, rec, false);
        }, this.config.busyPollMs);
        if (typeof rec.pollTimer.unref === 'function') rec.pollTimer.unref();
      }
      return;
    }
    // 空闲:投递
    if (rec.timer) clearTimeout(rec.timer);
    if (rec.pollTimer) clearTimeout(rec.pollTimer);
    rec.timer = null;
    rec.pollTimer = null;
    this.pending.delete(key);
    this.#flush(meetingId, rec);
  }

  async #flush(meetingId, rec) {
    if (rec.msgs.length === 0) return;
    const mainAgent = this.resolveMainAgent(meetingId);
    if (!mainAgent) return;
    const fresh = rec.msgs.sort((a, b) => a.floor - b.floor);
    const meeting = this.getSnapshot(meetingId) ?? { floors: [] };
    const before = meeting.floors?.filter((f) => f.floor < fresh[0].floor) ?? [];
    const digest = before.slice(-this.config.digestFloorCount);
    const text = buildDigestText(meetingId, fresh, digest);
    const last = fresh[fresh.length - 1];
    await this.#deliver(mainAgent, rec.seat, text, {
      kind: ROUNDTABLE_SOURCE_KIND,
      form: 'relay',
      senderSessionId: last.from.sessionId,
      meetingId,
      floor: last.floor
    }).catch((e) => this.ctx.logger.warn(`[roundtable] 摘要投递 ${rec.seat.seatId} 失败: ${String(e)}`));
    // 记录投递时间:冷却期内该接收方的新消息继续合并,防止逐条涌入
    this.lastDeliveredAt.set(`${meetingId}:${rec.seat.seatId}`, Date.now());
  }

  /** 单条/摘要投递:主模型走 agent.followup,子代理走 ctx.subagents.followup */
  async #deliver(mainAgent, seat, text, source) {
    if (!this.config.deliverEnabled) return;
    if (seat.role === 'main') {
      const message = createUserMessage({
        content: [{ type: 'text', text }],
        source
      });
      mainAgent.followup(message);
      return;
    }
    if (!seat.sessionId) return;
    const controller = new AbortController();
    await this.ctx.subagents.followup(mainAgent, seat.sessionId, [{ type: 'text', text }], {
      source,
      signal: controller.signal
    });
  }
}

