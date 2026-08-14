/**
 * roundtable_post 工具:参会人在圆桌上公开发言(所有参会 AI 可用)。
 * @module dsh-roundtable/tools/roundtable_post
 */
import { defineTool } from '@deepseek-ai/dsh-tools';

export function registerRoundtablePostTool(ctx, meetings, bus) {
  ctx.tools.register(defineTool({
    name: 'roundtable_post',
    description: '在圆桌会议上公开发言。发言会编号为楼层并广播给所有参会人;@某个席位(如 @AI-3)表示请该席位重点关注,但消息依然全员可见。只有本会议参会人可以发言。',
    parameters: {
      text: {
        type: 'string',
        required: true,
        description: '发言内容(≤2000 字符);可用 @席位ID 提及'
      },
      meeting_id: {
        type: 'string',
        description: '会议 ID;若不传且你只属于一个进行中的会议,则自动使用'
      }
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          floor: { type: 'number', required: true },
          ts: { type: 'number', required: true },
          mentions: { type: 'array', items: { type: 'string' }, required: true }
        }
      },
      render: (args, value) => [{
        type: 'text',
        text: `已发布到圆桌:第${value.floor}楼${value.mentions.length > 0 ? `(提及 ${value.mentions.join(',')})` : ''}`
      }]
    },
    async execute(args, exec) {
      const agent = exec.agent;
      if (!agent) throw new Error('roundtable_post 需要调用代理');
      const sessionId = agent.session.header.id;
      const meetingId = args.meeting_id ?? resolveActiveMeeting(meetings, sessionId);
      if (!meetingId) throw new Error('roundtable_post: 未找到你参与的进行中会议,请提供 meeting_id');
      return bus.post(meetingId, sessionId, args.text);
    }
  }));
}

/** 解析调用者唯一的进行中会议(按席位 sessionId 匹配,主模型与子代理通用);0 个或多个时返回 undefined */
export function resolveActiveMeeting(meetings, sessionId) {
  const active = [...meetings.meetings.values()]
    .map((e) => e.snapshot)
    .filter((s) => s.status === 'discussing' && s.seats.some((seat) => seat.sessionId === sessionId));
  if (active.length === 1) return active[0].meetingId;
  return undefined;
}
