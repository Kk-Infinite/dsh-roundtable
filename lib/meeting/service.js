/**
 * 会议服务:会议生命周期、席位注册(含 per-seat 模型)、子代理拉起。
 * @module dsh-roundtable/meeting/service
 */
import { randomUUID } from 'node:crypto';
import { buildRoster, findSeatBySessionId } from './roster.js';
import { buildBriefing, startMessage, endMessage } from './briefing.js';

/**
 * @param ctx cordis 上下文
 * @param store RoundTableStore
 * @param bus RoundTableBus(用于会议开始/结束的系统消息)
 * @param config 插件配置
 */
export class MeetingService {
  constructor(ctx, store, bus, config) {
    this.ctx = ctx;
    this.store = store;
    this.bus = bus;
    this.config = config;
    /** 运行期会议表:meetingId → { snapshot, mainAgent } */
    this.meetings = new Map();
  }

  /**
   * 创建会议:规划席位 → 拉起子代理 → 落库 → 系统开场消息。
   * @param opts { parent, topic, workers?, assistants?, models?, labels? }
   */
  async create(opts) {
    const { parent, topic } = opts;
    if (!topic || String(topic).trim().length === 0) {
      throw new Error('round_table: 议题 topic 不能为空');
    }
    const workers = Math.min(opts.workers ?? this.config.defaultWorkers, this.config.maxSeats - 2);
    const assistants = Math.min(opts.assistants ?? this.config.defaultAssistants, this.config.maxSeats - workers - 2);
    const mainSessionId = parent.session.header.id;

    const seats = buildRoster({
      mainSessionId,
      workers,
      assistants,
      models: opts.models,
      labels: opts.labels
    });
    // 主模型席位回填自身模型(供 UI 显示对应 AI 图标)
    const mainModel = parent.options?.model;
    const mainSeat = seats.find((s) => s.seatId === 'Main');
    if (mainSeat && mainModel) mainSeat.model = mainModel;
    const meetingId = `rt-${randomUUID()}`;
    const snapshot = {
      meetingId,
      topic: String(topic),
      status: 'discussing',
      createdAt: Date.now(),
      endedAt: null,
      parentSessionId: mainSessionId,
      seats,
      floors: [],
      nextFloor: 1,
      stats: { messageCount: 0, perSeat: {} }
    };
    this.meetings.set(meetingId, { snapshot, mainAgent: parent });

    // 拉起子代理(并行);失败席位标记 inactive 不阻断会议
    await Promise.all(seats
      .filter((s) => s.role === 'worker' || s.role === 'assistant')
      .map((seat) => this.#spawnChild(meetingId, seat, parent, snapshot)));

    await this.store.create(snapshot);

    // 系统开场消息(楼层 1)
    await this.bus.postSystem(meetingId, startMessage(snapshot));
    return this.get(meetingId);
  }

  async #spawnChild(meetingId, seat, parent, snapshot) {
    const controller = new AbortController();
    try {
      const { childId } = await this.ctx.subagents.startContinuable({
        provider: this.config.provider,
        label: `${seat.seatId} ${seat.label}`,
        request: {
          prompt: [{ type: 'text', text: buildBriefing(snapshot) }],
          parent,
          ...(seat.agentOptions !== undefined ? { agentOptions: seat.agentOptions } : {})
        },
        signal: controller.signal
      });
      seat.sessionId = childId;
      // 回填实际使用的模型(未显式指定时),供 UI 按模型显示对应 AI 图标
      await this.#backfillModel(childId, seat);
      this.ctx.logger.info(`[roundtable] ${meetingId} 席位 ${seat.seatId} 入席: ${childId}${seat.model ? ` (${seat.model})` : ''}`);
    } catch (error) {
      seat.active = false;
      this.ctx.logger.warn(`[roundtable] ${meetingId} 席位 ${seat.seatId} 入席失败: ${String(error)}`);
    }
  }

  /** 从 live agent 读取实际模型回填 seat.model(已显式指定的保留) */
  async #backfillModel(childId, seat) {
    if (seat.model) return;
    try {
      // startContinuable 返回时 agent 可能尚未注册,短延迟后再读一次
      for (let i = 0; i < 3; i++) {
        const agent = this.ctx.agents?.get(childId);
        const model = agent?.options?.model;
        if (model) {
          seat.model = model;
          return;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
    } catch {
      /* 读取失败不阻断入席 */
    }
  }

  /** 结束会议(仅主模型/主持人) */
  async end(meetingId, parent, reason) {
    const entry = this.meetings.get(meetingId);
    if (!entry) throw new Error(`round_table: 会议 ${meetingId} 不存在或不在本进程运行`);
    if (entry.snapshot.status !== 'discussing') throw new Error(`round_table: 会议已结束`);
    const callerId = parent.session.header.id;
    if (callerId !== entry.snapshot.parentSessionId) {
      throw new Error('round_table: 只有会议主模型(主持人)可以结束会议');
    }
    // 丢弃仍在合并窗口/挂起中的历史消息,避免结束后补发旧摘要
    this.bus.discardPending(meetingId);
    await this.bus.postSystem(meetingId, endMessage(entry.snapshot, entry.snapshot.stats.messageCount));
    await this.store.end(meetingId, reason);
    entry.snapshot.status = 'ended';
    entry.snapshot.endedAt = Date.now();
    return entry.snapshot;
  }

  /** 取会议:运行期优先,否则查存储(历史会议) */
  async get(meetingId) {
    const entry = this.meetings.get(meetingId);
    if (entry) return entry.snapshot;
    return this.store.get(meetingId);
  }

  async listBySession(sessionId) {
    // 运行期(进行中)+ 存储(历史)合并去重
    const live = [...this.meetings.values()]
      .map((e) => e.snapshot)
      .filter((s) => s.parentSessionId === sessionId);
    const stored = await this.store.listBySession(sessionId);
    const seen = new Set(live.map((s) => s.meetingId));
    return [...live, ...stored.filter((s) => !seen.has(s.meetingId))]
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  /** 调用者是否为本会议在席参会人 */
  isParticipant(meetingId, sessionId) {
    const entry = this.meetings.get(meetingId);
    if (!entry) return false;
    return findSeatBySessionId(entry.snapshot.seats, sessionId) !== undefined;
  }
}
