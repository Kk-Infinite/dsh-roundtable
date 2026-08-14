/**
 * 席位表:seatId 生成、会话 ID 映射、校验。
 * @module dsh-roundtable/meeting/roster
 */

/** 生成席位 ID:Main / AI-1..AI-N / Asst-1..Asst-M / Human */
export function seatIdFor(role, index) {
  if (role === 'main') return 'Main';
  if (role === 'human') return 'Human';
  if (role === 'assistant') return `Asst-${index}`;
  return `AI-${index}`;
}

/**
 * 构建席位表。
 * @param opts { mainSessionId, workers, assistants, models?, labels? }
 * @returns Seat[]
 */
export function buildRoster(opts) {
  const { mainSessionId, workers, assistants } = opts;
  const seats = [];
  const now = Date.now();
  seats.push({
    seatId: 'Main',
    role: 'main',
    sessionId: mainSessionId,
    label: '主模型',
    joinedAt: now,
    active: true
  });
  for (let i = 1; i <= workers; i++) {
    seats.push({
      seatId: `AI-${i}`,
      role: 'worker',
      label: `工人 ${i}`,
      joinedAt: now,
      active: true
    });
  }
  for (let i = 1; i <= assistants; i++) {
    seats.push({
      seatId: `Asst-${i}`,
      role: 'assistant',
      label: `助手 ${i}`,
      joinedAt: now,
      active: true
    });
  }
  seats.push({
    seatId: 'Human',
    role: 'human',
    label: '你',
    joinedAt: now,
    active: true
  });
  // 应用自定义标签
  if (opts.labels) {
    for (const { seatId, label } of opts.labels) {
      const s = seats.find((x) => x.seatId === seatId);
      if (s) s.label = label;
    }
  }
  // 应用 per-seat 模型:写入 seat.model(展示)与 seat.agentOptions(创建子代理时使用)
  if (opts.models) {
    for (const cfg of opts.models) {
      const s = seats.find((x) => x.seatId === cfg.seatId);
      if (s) {
        const ao = {};
        if (cfg.provider !== undefined) ao.provider = cfg.provider;
        if (cfg.model !== undefined) ao.model = cfg.model;
        if (cfg.maxTokens !== undefined) ao.maxTokens = cfg.maxTokens;
        if (Object.keys(ao).length > 0) s.agentOptions = ao;
        s.model = cfg.model ?? cfg.provider ?? s.model;
      }
    }
  }
  return seats;
}

/** 按 sessionId 找席位(子代理/主模型调用 roundtable_post 时校验身份) */
export function findSeatBySessionId(seats, sessionId) {
  if (!sessionId) return undefined;
  return seats.find((s) => s.sessionId === sessionId && s.active);
}

/** 按 seatId 找席位 */
export function findSeatById(seats, seatId) {
  return seats.find((s) => s.seatId === seatId);
}

/** 所有可投递的在席席位(排除某席位) */
export function deliverableSeats(seats, exceptSeatId) {
  return seats.filter((s) => s.active && s.seatId !== exceptSeatId);
}
