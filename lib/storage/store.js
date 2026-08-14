/**
 * 会议快照存储:封装 ctx.storageDomain(唯一事实源)。
 * 圆桌数据一律只存这里,不写会话日志(持久化白名单约束,见方案 07 §8)。
 * @module dsh-roundtable/storage/store
 */
import { z } from 'zod';
import { defineDomain } from '@deepseek-ai/dsh-storage-domain';

/** 楼层消息 schema(与 01-通信设计 §3.1 对齐) */
const floorSchema = z.object({
  meetingId: z.string(),
  floor: z.number().int().positive(),
  ts: z.number(),
  from: z.object({
    seatId: z.string(),
    sessionId: z.string().optional(),
    label: z.string()
  }),
  kind: z.enum(['speech', 'system', 'control']),
  text: z.string(),
  mentions: z.array(z.string()),
  meta: z.record(z.unknown()).optional()
});

/** 席位 schema */
const seatSchema = z.object({
  seatId: z.string(),
  role: z.enum(['main', 'worker', 'assistant', 'human']),
  sessionId: z.string().optional(),
  label: z.string(),
  model: z.string().optional(),
  avatar: z.string().optional(),
  joinedAt: z.number(),
  active: z.boolean()
});

/** 会议快照 schema */
const meetingSnapshotSchema = z.object({
  meetingId: z.string(),
  topic: z.string(),
  status: z.enum(['discussing', 'ended', 'archived', 'corrupt']),
  createdAt: z.number(),
  endedAt: z.number().nullable(),
  parentSessionId: z.string(),
  seats: z.array(seatSchema),
  floors: z.array(floorSchema),
  nextFloor: z.number().int().positive(),
  stats: z.object({
    messageCount: z.number(),
    perSeat: z.record(z.number())
  })
});

/** 索引条目 */
const indexSchema = z.object({
  meetings: z.array(z.object({
    meetingId: z.string(),
    topic: z.string(),
    status: z.enum(['discussing', 'ended', 'archived', 'corrupt']),
    createdAt: z.number(),
    floorCount: z.number()
  }))
});

/** 域声明 */
const roundtableDomain = defineDomain({
  name: 'roundtable',
  version: 1,
  tables: {
    meetings: { valueSchema: meetingSnapshotSchema }
  },
  global: {
    schema: indexSchema,
    initial: { meetings: [] }
  }
});

/**
 * 会议存储。惰性打开域(首次使用才 await open),避免 apply 必须异步。
 */
export class RoundTableStore {
  /** @param ctx cordis 上下文(须挂 storageDomain) */
  constructor(ctx) {
    this.ctx = ctx;
    this.domainPromise = null;
  }

  /** 打开域(幂等,进程内单例) */
  domain() {
    if (this.domainPromise === null) {
      this.domainPromise = this.ctx.storageDomain.open(roundtableDomain);
    }
    return this.domainPromise;
  }

  async create(snapshot) {
    const domain = await this.domain();
    await domain.table('meetings').put(snapshot.meetingId, snapshot);
    await this.#touchIndex(snapshot);
  }

  /** 原子追加楼层(幂等:同一 floor 不重复追加) */
  async appendMessage(meetingId, msg) {
    const domain = await this.domain();
    const table = domain.table('meetings');
    let appended = false;
    await table.update(meetingId, (m) => {
      if (m.floors.some((f) => f.floor === msg.floor)) return m;
      appended = true;
      const perSeat = { ...m.stats.perSeat };
      perSeat[msg.from.seatId] = (perSeat[msg.from.seatId] ?? 0) + 1;
      return {
        ...m,
        floors: [...m.floors, msg],
        nextFloor: Math.max(m.nextFloor, msg.floor + 1),
        stats: { messageCount: m.stats.messageCount + 1, perSeat }
      };
    });
    if (appended) await this.#touchFloorCount(meetingId);
  }

  async end(meetingId, reason) {
    const domain = await this.domain();
    await domain.table('meetings').update(meetingId, (m) => ({
      ...m,
      status: 'ended',
      endedAt: Date.now()
    }));
    await this.#touchIndexByGet(meetingId);
  }

  /** 更新某席位字段(如模型/推理等级),持久化到存储 */
  async updateSeat(meetingId, seatId, patch) {
    const domain = await this.domain();
    await domain.table('meetings').update(meetingId, (m) => ({
      ...m,
      seats: m.seats.map((s) => s.seatId === seatId ? { ...s, ...patch } : s)
    }));
  }

  async get(meetingId) {
    const domain = await this.domain();
    return domain.table('meetings').get(meetingId);
  }

  /** 按所属会话列出(UI 挂载查询) */
  async listBySession(sessionId) {
    const domain = await this.domain();
    const out = [];
    for (const [, v] of domain.table('meetings').entries()) {
      if (v.parentSessionId === sessionId) out.push(v);
    }
    out.sort((a, b) => a.createdAt - b.createdAt);
    return out;
  }

  async list() {
    const domain = await this.domain();
    return domain.global.get().meetings;
  }

  #touchIndex(snapshot) {
    return this.#updateIndex((idx) => {
      if (idx.meetings.some((m) => m.meetingId === snapshot.meetingId)) return idx;
      return {
        meetings: [...idx.meetings, {
          meetingId: snapshot.meetingId,
          topic: snapshot.topic,
          status: snapshot.status,
          createdAt: snapshot.createdAt,
          floorCount: snapshot.floors.length
        }]
      };
    });
  }

  #touchFloorCount(meetingId) {
    return this.#updateIndex((idx) => ({
      meetings: idx.meetings.map((m) => m.meetingId === meetingId ? { ...m, floorCount: m.floorCount + 1 } : m)
    }));
  }

  #touchIndexByGet(meetingId) {
    return this.#updateIndex(async (idx) => {
      const snap = await this.get(meetingId);
      return {
        meetings: idx.meetings.map((m) => m.meetingId === meetingId ? {
          ...m, status: snap?.status ?? m.status, floorCount: snap?.floors.length ?? m.floorCount
        } : m)
      };
    });
  }

  async #updateIndex(fn) {
    const domain = await this.domain();
    const value = await fn(domain.global.get());
    await domain.global.set(value);
  }
}
