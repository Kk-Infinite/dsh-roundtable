/**
 * 插件配置 schema 与默认值。
 * 所有可调参数集中于此,避免魔法数散落。
 * @module dsh-roundtable/config
 */
import z from '@deepseek-ai/schemastery';

export const Config = z.object({
  /** 拉起子代理所用的 provider(与 tool-subagent 一致) */
  provider: z.string().default('spawn'),
  /** 同一参会人的消息合并投递窗口(ms) */
  deliverWindowMs: z.number().default(2000),
  /** 摘要附带的历史楼层数 */
  digestFloorCount: z.number().default(5),
  /** 忙闲感知合并:接收方正在忙(running/有排队)时,不投递,轮询等待空闲后合并投递 */
  busyAwareMerge: z.boolean().default(true),
  /** 忙时轮询间隔(ms):接收方忙时每隔该时长检查一次,空闲后投递 */
  busyPollMs: z.number().default(10000),
  /** 忙时合并条数上限:累计达到该条数立即投递,不再等待空闲 */
  busyMaxCount: z.number().default(20),
  /** 单条发言字符上限 */
  maxMessageLength: z.number().default(2000),
  /** 单会议席位上限 */
  maxSeats: z.number().default(32),
  /** round_table 默认 worker 数 */
  defaultWorkers: z.number().default(10),
  /** 默认助手数 */
  defaultAssistants: z.number().default(2),
  /** 每人每分钟发言上限(0 = 不限) */
  maxRatePerMinute: z.number().default(10),
  /** 会议结束后是否保留子代理(便于后续私聊分配任务) */
  keepChildrenAfterEnd: z.boolean().default(true),
  /** 是否向参会人投递通知(可只记录不投递,用于测试) */
  deliverEnabled: z.boolean().default(true),
  /** HTTP/SSE 路由前缀 */
  routePath: z.string().default('/roundtable')
});
