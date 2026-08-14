/**
 * 简报与系统消息组装(薄封装,复用 protocol 的纯函数)。
 * @module dsh-roundtable/meeting/briefing
 */
import { buildBriefing, systemMessageText } from '../protocol.js';

export { buildBriefing };

export function startMessage(meeting) {
  return systemMessageText(meeting, 'start');
}

export function endMessage(meeting, floorCount) {
  return systemMessageText(meeting, 'end', { floorCount });
}
