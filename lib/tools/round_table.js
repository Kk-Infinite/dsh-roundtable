/**
 * round_table 工具:创建/结束圆桌会议(主模型/主持人使用)。
 * @module dsh-roundtable/tools/round_table
 */
import { defineTool } from '@deepseek-ai/dsh-tools';

const seatSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    seatId: { type: 'string', required: true },
    role: { type: 'string', required: true },
    label: { type: 'string', required: true },
    sessionId: { type: 'string' },
    model: { type: 'string' },
    active: { type: 'boolean', required: true }
  }
};

export function registerRoundTableTool(ctx, meetings) {
  ctx.tools.register(defineTool({
    name: 'round_table',
    description: '创建或结束一场圆桌会议。创建时按 workers/assistants 数量拉起参会子代理(可 per-seat 指定模型),随后所有参会人通过 roundtable_post 在圆桌上公开发言。仅主模型(主持人)可结束会议。',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['create', 'end'],
        description: 'create=创建会议;end=结束会议(仅主持人)'
      },
      topic: {
        type: 'string',
        description: '议题(create 必填)'
      },
      workers: {
        type: 'number',
        description: 'worker 子代理数量(默认 10)'
      },
      assistants: {
        type: 'number',
        description: '助手数量(默认 2)'
      },
      meeting_id: {
        type: 'string',
        description: '会议 ID(end 必填)'
      },
      end_reason: {
        type: 'string',
        description: '结束原因(end 可选)'
      },
      models: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            seatId: { type: 'string', required: true },
            provider: { type: 'string' },
            model: { type: 'string' },
            maxTokens: { type: 'number' }
          }
        },
        description: 'per-seat 模型覆盖,如 [{seatId:"Asst-1", model:"deepseek-v4-flash"}]'
      },
      labels: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            seatId: { type: 'string', required: true },
            label: { type: 'string', required: true }
          }
        },
        description: '席位展示名,如 [{seatId:"AI-1", label:"后端架构师"}]'
      }
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          meetingId: { type: 'string', required: true },
          action: { type: 'string', required: true },
          status: { type: 'string', required: true },
          topic: { type: 'string' },
          seats: { type: 'array', items: seatSchema }
        }
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.action === 'create'
          ? `圆桌会议已创建 ${value.meetingId}:${value.topic}(状态 ${value.status},${value.seats?.length ?? 0} 席)。参会人将陆续收到开场简报,请等待大家发言。`
          : `圆桌会议已结束 ${value.meetingId}(状态 ${value.status})。`
      }]
    },
    async execute(args, exec) {
      const parent = exec.agent;
      if (!parent) throw new Error('round_table 需要调用代理');
      if (args.action === 'create') {
        const meeting = await meetings.create({
          parent,
          topic: args.topic,
          workers: args.workers,
          assistants: args.assistants,
          models: args.models,
          labels: args.labels
        });
        return {
          meetingId: meeting.meetingId,
          action: 'create',
          status: meeting.status,
          topic: meeting.topic,
          seats: meeting.seats.map(({ sessionId, seatId, role, label, model, active }) => ({
            seatId,
            role,
            label,
            active,
            ...(sessionId !== undefined ? { sessionId } : {}),
            ...(model !== undefined ? { model } : {})
          }))
        };
      }
      if (args.action === 'end') {
        if (!args.meeting_id) throw new Error('round_table: end 需要 meeting_id');
        const meeting = await meetings.end(args.meeting_id, parent, args.end_reason);
        return { meetingId: meeting.meetingId, action: 'end', status: meeting.status };
      }
      throw new Error(`round_table: 未知 action "${args.action}"`);
    }
  }));
}
