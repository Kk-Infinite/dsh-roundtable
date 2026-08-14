/**
 * roundtable_state 工具:查询会议状态与最近楼层(参会人/主模型可用)。
 * @module dsh-roundtable/tools/roundtable_state
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { resolveActiveMeeting } from './roundtable_post.js';
import { findSeatBySessionId } from '../meeting/roster.js';

const floorSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    floor: { type: 'number', required: true },
    ts: { type: 'number', required: true },
    from: {
      type: 'object',
      additionalProperties: false,
      required: true,
      properties: {
        seatId: { type: 'string', required: true },
        label: { type: 'string', required: true }
      }
    },
    kind: { type: 'string', required: true },
    text: { type: 'string', required: true },
    mentions: { type: 'array', items: { type: 'string' }, required: true }
  }
};

export function registerRoundtableStateTool(ctx, meetings) {
  ctx.tools.register(defineTool({
    name: 'roundtable_state',
    description: '查询你参与的圆桌会议当前状态与最近楼层(适合在发言前了解讨论进度)。',
    parameters: {
      meeting_id: {
        type: 'string',
        description: '会议 ID;不传则自动使用你唯一的进行中会议'
      }
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          meetingId: { type: 'string', required: true },
          topic: { type: 'string', required: true },
          status: { type: 'string', required: true },
          floorCount: { type: 'number', required: true },
          mySeat: { type: 'string' },
          recentFloors: { type: 'array', items: floorSchema, required: true }
        }
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.status === 'discussing'
          ? `圆桌会议 ${value.meetingId}:${value.topic},已 ${value.floorCount} 楼,你在席位 ${value.mySeat ?? '?'}。最近楼层:\n${value.recentFloors.map((f) => `#${f.floor} ${f.from.seatId}: ${f.text}`).join('\n')}`
          : `圆桌会议 ${value.meetingId} 已结束(${value.status}),共 ${value.floorCount} 楼。`
      }]
    },
    async execute(args, exec) {
      const agent = exec.agent;
      if (!agent) throw new Error('roundtable_state 需要调用代理');
      const sessionId = agent.session.header.id;
      const entry = args.meeting_id
        ? meetings.meetings.get(args.meeting_id)
        : [...meetings.meetings.values()].find((e) => e.snapshot.status === 'discussing' && e.snapshot.parentSessionId === sessionId);
      if (!entry) {
        const id = resolveActiveMeeting(meetings, sessionId);
        const stored = id ? await meetings.get(id) : undefined;
        if (!stored) throw new Error('roundtable_state: 未找到相关会议');
        return project(stored, sessionId);
      }
      return project(entry.snapshot, sessionId);
    }
  }));
}

function project(snapshot, sessionId) {
  const seat = findSeatBySessionId(snapshot.seats, sessionId);
  return {
    meetingId: snapshot.meetingId,
    topic: snapshot.topic,
    status: snapshot.status,
    floorCount: snapshot.floors.length,
    ...(seat?.seatId !== undefined ? { mySeat: seat.seatId } : {}),
    recentFloors: snapshot.floors.slice(-5).map(({ floor, ts, from, kind, text, mentions }) => ({
      floor, ts, from: { seatId: from.seatId, label: from.label }, kind, text, mentions
    }))
  };
}
