/**
 * /roundtable HTTP 路由:会议列表/详情、人类发言 POST、SSE 流、素材服务。
 * @module dsh-roundtable/routes/http
 */
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSETS_DIR = fileURLToPath(new URL('../../assets/', import.meta.url));

const MIME = {
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.json': 'application/json',
  '.svg': 'image/svg+xml'
};

export class RoundTableRoutes {
  /**
   * @param ctx cordis 上下文
   * @param store RoundTableStore
   * @param bus RoundTableBus
   * @param sseHub SseHub
   * @param config 插件配置
   * @param meetings MeetingService 运行期会议表(取席位 sessionId 与快照)
   * @param modelOverride ModelOverrideManager(切换席位模型)
   */
  constructor(ctx, store, bus, sseHub, config, meetings, modelOverride) {
    this.ctx = ctx;
    this.store = store;
    this.bus = bus;
    this.sseHub = sseHub;
    this.config = config;
    this.meetings = meetings;
    this.modelOverride = modelOverride;
  }

  /** 挂载路由(返回 disposer) */
  mount() {
    const disposes = [];
    disposes.push(this.ctx.webServer.register({
      kind: 'prefix',
      path: this.config.routePath,
      handler: (req, res) => this.handle(req, res).catch((e) => {
        this.#json(res, 500, { error: String(e) });
      })
    }));
    return () => { for (const d of disposes) d(); };
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const base = this.config.routePath;
    const path = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : url.pathname;
    const parts = path.split('/').filter(Boolean);
    const method = req.method ?? 'GET';

    // GET /roundtable/assets/<file>
    if (parts[0] === 'assets') {
      await this.#serveAsset(res, parts.slice(1).join('/'));
      return;
    }

    // GET /roundtable/meetings?session=<sessionId>
    if (parts[0] === 'meetings' && parts.length === 1 && method === 'GET') {
      const session = url.searchParams.get('session');
      if (!session) return this.#json(res, 400, { error: '缺少 session 参数' });
      const list = await this.store.listBySession(session);
      return this.#json(res, 200, list.map(summary));
    }

    // GET /roundtable/meetings/<id> | /roundtable/meetings/<id>/stream
    if (parts[0] === 'meetings' && parts.length >= 2) {
      const meetingId = parts[1];
      if (method === 'GET' && parts[2] === 'stream') {
        this.sseHub.subscribe(meetingId, res);
        return;
      }
      if (method === 'GET' && parts.length === 2) {
        const m = await this.store.get(meetingId);
        if (!m) return this.#json(res, 404, { error: '会议不存在' });
        return this.#json(res, 200, m);
      }
      // POST /roundtable/meetings/<id>/messages  人类发言
      if (method === 'POST' && parts[2] === 'messages') {
        const body = await readJsonBody(req);
        const text = body?.text;
        if (typeof text !== 'string' || text.trim().length === 0) {
          return this.#json(res, 400, { error: 'text 不能为空' });
        }
        const result = await this.bus.postHuman(meetingId, text);
        return this.#json(res, 200, result);
      }
      // GET /roundtable/meetings/<id>/models  列可用模型(供成员面板下拉)
      if (method === 'GET' && parts[2] === 'models') {
        const m = await this.store.get(meetingId);
        if (!m) return this.#json(res, 404, { error: '会议不存在' });
        const { groups, failures } = await this.modelOverride.listModels();
        return this.#json(res, 200, { groups, failures });
      }
      // POST /roundtable/meetings/<id>/seats/<seatId>/model  切换席位模型(可带 reasoningEffort)
      if (method === 'POST' && parts[2] === 'seats' && parts.length === 5 && parts[4] === 'model') {
        const seatId = parts[3];
        const m = await this.store.get(meetingId);
        if (!m) return this.#json(res, 404, { error: '会议不存在' });
        const seat = m.seats.find((s) => s.seatId === seatId);
        if (!seat) return this.#json(res, 404, { error: '席位不存在' });
        if (seat.role === 'main' || seat.role === 'human') {
          return this.#json(res, 400, { error: '主模型/人类席位不可在此切换' });
        }
        const body = await readJsonBody(req);
        const provider = body?.provider;
        const model = body?.model;
        const reasoningEffort = body?.reasoningEffort;
        if (typeof provider !== 'string' || typeof model !== 'string' || !provider || !model) {
          return this.#json(res, 400, { error: '需要 provider 与 model' });
        }
        // 更新覆盖表;同步运行期快照 + 存储中的 seat.model / provider / reasoningEffort
        const ok = this.modelOverride.set(seat.sessionId, provider, model, reasoningEffort);
        if (!ok) return this.#json(res, 400, { error: '席位无会话地址' });
        const patch = { model, provider };
        if (reasoningEffort !== undefined) patch.reasoningEffort = reasoningEffort;
        else patch.reasoningEffort = null;
        const live = this.meetings?.meetings.get(meetingId);
        if (live) {
          const liveSeat = live.snapshot.seats.find((s) => s.seatId === seatId);
          if (liveSeat) Object.assign(liveSeat, patch);
        }
        await this.store.updateSeat(meetingId, seatId, patch);
        return this.#json(res, 200, { seatId, provider, model, reasoningEffort });
      }
      // POST /roundtable/meetings/<id>/seats/<seatId>/effort  仅切换推理等级
      if (method === 'POST' && parts[2] === 'seats' && parts.length === 5 && parts[4] === 'effort') {
        const seatId = parts[3];
        const m = await this.store.get(meetingId);
        if (!m) return this.#json(res, 404, { error: '会议不存在' });
        const seat = m.seats.find((s) => s.seatId === seatId);
        if (!seat) return this.#json(res, 404, { error: '席位不存在' });
        if (seat.role === 'main' || seat.role === 'human') {
          return this.#json(res, 400, { error: '主模型/人类席位不可在此切换' });
        }
        const body = await readJsonBody(req);
        const reasoningEffort = body?.reasoningEffort;
        // 空字符串表示恢复默认(清除 effort 覆盖)
        if (typeof reasoningEffort !== 'string') {
          return this.#json(res, 400, { error: '需要 reasoningEffort' });
        }
        const ok = this.modelOverride.setEffort(seat.sessionId, reasoningEffort);
        if (!ok) return this.#json(res, 400, { error: '席位无会话地址' });
        const patch2 = reasoningEffort.length > 0
          ? { reasoningEffort }
          : { reasoningEffort: null };
        const live2 = this.meetings?.meetings.get(meetingId);
        if (live2) {
          const liveSeat2 = live2.snapshot.seats.find((s) => s.seatId === seatId);
          if (liveSeat2) Object.assign(liveSeat2, patch2);
        }
        await this.store.updateSeat(meetingId, seatId, patch2);
        return this.#json(res, 200, { seatId, reasoningEffort });
      }
    }

    return this.#json(res, 404, { error: 'not found' });
  }

  async #serveAsset(res, rawPath) {
    if (!rawPath) return this.#json(res, 400, { error: '缺少文件名' });
    const name = decodeURIComponent(rawPath);
    // 允许子目录(如 ai-icons/xx.png),但拒绝路径穿越与绝对路径
    if (name.includes('..') || name.includes('\\') || name.startsWith('/')) {
      return this.#json(res, 400, { error: '非法文件名' });
    }
    const filePath = join(ASSETS_DIR, name);
    let buf;
    try {
      buf = await readFile(filePath);
    } catch {
      return this.#json(res, 404, { error: '素材不存在' });
    }
    const type = MIME[extname(name).toLowerCase()] ?? 'application/octet-stream';
    // manifest 每次直读(可能随插件更新变化),其余素材可缓存
    const cache = name === 'manifest.json' ? 'no-store' : 'public, max-age=3600';
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': cache,
      'Content-Length': buf.length
    });
    res.end(buf);
  }

  #json(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(body);
  }
}

function summary(m) {
  return {
    meetingId: m.meetingId,
    topic: m.topic,
    status: m.status,
    createdAt: m.createdAt,
    endedAt: m.endedAt,
    floorCount: m.floors.length,
    seatCount: m.seats.filter((s) => s.active).length
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(chunks.length === 0 ? null : JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}
