/**
 * 纯逻辑限流:滑动窗口(60s)。可独立单测。
 * @module dsh-roundtable/bus/throttle
 */
export class RateLimiter {
  /** @param limitPerMinute 每分钟上限;<=0 表示不限 */
  constructor(limitPerMinute) {
    this.limit = limitPerMinute;
    this.hits = new Map();
  }

  /**
   * @param key 限流键(如 `${meetingId}:${seatId}`)
   * @param now 可选时钟(测试注入)
   * @returns 是否放行
   */
  allow(key, now = Date.now()) {
    if (this.limit <= 0) return true;
    const window = 60_000;
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < window);
    if (arr.length >= this.limit) {
      this.hits.set(key, arr);
      return false;
    }
    arr.push(now);
    this.hits.set(key, arr);
    return true;
  }

  /** 清空(测试/会议结束) */
  clear() {
    this.hits.clear();
  }
}
