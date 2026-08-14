/**
 * SSE 广播中心:为每个会议维护在线订阅(客户端 EventSource),广播楼层/状态。
 * @module dsh-roundtable/routes/sse
 */
export class SseHub {
  constructor() {
    /** meetingId → Set<ServerResponse> */
    this.subscribers = new Map();
  }

  /** 挂接一个订阅连接(由 http 路由调用) */
  subscribe(meetingId, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 3000\n\n');
    let set = this.subscribers.get(meetingId);
    if (!set) {
      set = new Set();
      this.subscribers.set(meetingId, set);
    }
    set.add(res);
    res.on('close', () => this.#drop(meetingId, res));
  }

  /** 广播一条圆桌消息 */
  broadcast(msg) {
    const set = this.subscribers.get(msg.meetingId);
    if (!set || set.size === 0) return;
    const payload = `event: floor\ndata: ${JSON.stringify(msg)}\n\n`;
    for (const res of set) {
      try {
        res.write(payload);
      } catch {
        this.#drop(msg.meetingId, res);
      }
    }
  }

  /** 广播会议状态变化 */
  broadcastStatus(meetingId, status) {
    const set = this.subscribers.get(meetingId);
    if (!set || set.size === 0) return;
    const payload = `event: status\ndata: ${JSON.stringify({ meetingId, status })}\n\n`;
    for (const res of set) {
      try {
        res.write(payload);
      } catch {
        this.#drop(meetingId, res);
      }
    }
  }

  #drop(meetingId, res) {
    const set = this.subscribers.get(meetingId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) this.subscribers.delete(meetingId);
  }

  /** 插件卸载清理 */
  dispose() {
    for (const set of this.subscribers.values()) {
      for (const res of set) {
        try {
          res.end();
        } catch { /* 忽略 */ }
      }
    }
    this.subscribers.clear();
  }
}
