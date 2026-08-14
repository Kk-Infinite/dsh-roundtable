/**
 * dsh-roundtable 插件入口:装配存储、总线、投递、路由、工具与圆桌公约。
 * @module dsh-roundtable
 */
import { Config } from './config.js';
import { RoundTableStore } from './storage/store.js';
import { MeetingService } from './meeting/service.js';
import { ModelOverrideManager } from './meeting/model-override.js';
import { RoundTableBus } from './bus/bus.js';
import { Deliverer } from './bus/deliver.js';
import { SseHub } from './routes/sse.js';
import { RoundTableRoutes } from './routes/http.js';
import { registerRoundTableTool } from './tools/round_table.js';
import { registerRoundtablePostTool } from './tools/roundtable_post.js';
import { registerRoundtableStateTool } from './tools/roundtable_state.js';

export const name = 'roundtable';
export const inject = ['tools', 'subagents', 'agents', 'llm', 'storageDomain', 'webServer', 'systemPrompt'];
export { Config };

export function apply(ctx, config) {
  const store = new RoundTableStore(ctx);
  const sseHub = new SseHub();

  /** 运行期会议表(由 MeetingService 持有);投递闭包延迟引用 */
  let meetings;

  const deliverer = new Deliverer(
    ctx,
    config,
    (meetingId) => meetings?.meetings.get(meetingId)?.mainAgent,
    (meetingId) => meetings?.meetings.get(meetingId)?.snapshot,
    (sessionId) => ctx.agents.get(sessionId)
  );

  const bus = new RoundTableBus(ctx, store, deliverer, sseHub, config, null);
  meetings = new MeetingService(ctx, store, bus, config);
  bus.meetingService = meetings; // 双向接线(构造顺序:bundle 避免循环)

  // 席位模型覆盖(成员面板切换 AI 成员模型)
  const modelOverride = new ModelOverrideManager(ctx);

  // 路由(HTTP + SSE + 素材)— 注册须包在 ctx.effect 内,与 client-modules 的 /plugins 同款(真实环境验证)
  ctx.effect(() => {
    const disposeRoute = new RoundTableRoutes(ctx, store, bus, sseHub, config, meetings, modelOverride).mount();
    return () => disposeRoute();
  }, 'roundtable routes');

  // 工具
  registerRoundTableTool(ctx, meetings);
  registerRoundtablePostTool(ctx, meetings, bus);
  registerRoundtableStateTool(ctx, meetings);

  // 圆桌公约(全局系统提示词段,order 在子代理委派上下文之后)
  ctx.systemPrompt.section({
    name: 'roundtable:convention',
    order: 121,
    text: `【圆桌公约】
- 圆桌会议窗口只记录公开发言。发言 = 调用 roundtable_post 工具把话发到圆桌上。
- 你收到的、以 〔圆桌会议〕 开头的消息,是公开广播:圆桌上所有人都能看到,不是单独发给你的。
- 你收到的、以 〔私信〕 开头的消息(或来自 send_message 的消息),只有你和对方可见。
- 在圆桌上发言时,@某个席位(如 @AI-3)表示"请该席位重点关注",但消息依然全员可见、与普通发言同等投递。
- 被召回参会的成员:不得再召回/委派自己的子代理,不得开启新的圆桌会议;你的全部能力都用于本次圆桌讨论。
- 详细的执行过程、工作汇报,请用私聊通道发回给主模型,不要发到圆桌上刷屏。`
  });

  // 清理(路由清理已并入上方 effect;这里只清理 SSE 订阅与模型覆盖监听)
  ctx.effect(() => {
    sseHub.dispose();
    modelOverride.dispose();
  }, 'roundtable cleanup');
}
