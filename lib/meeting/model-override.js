/**
 * 席位模型覆盖:运行期为子代理切换 provider/model/reasoningEffort。
 * 通过监听 agent/request waterfall 事件,在每次模型请求前替换调用配置。
 * @module dsh-roundtable/meeting/model-override
 */

/** 每个席位一条覆盖:sessionId → { provider, model, reasoningEffort? } */
export class ModelOverrideManager {
  /**
   * @param ctx cordis 上下文(需 llm 服务,用于列可用模型)
   */
  constructor(ctx) {
    this.ctx = ctx;
    /** sessionId → { provider, model, reasoningEffort? } */
    this.overrides = new Map();
    // 监听 agent/request:waterfall,命中覆盖则替换 provider/model/effort
    this._dispose = ctx.on('agent/request', async (payload, next) => {
      const base = await next();
      const override = payload.agent ? this.overrides.get(payload.agent.id) : undefined;
      if (!override) return base;
      return {
        ...base,
        ...(override.provider ? { provider: override.provider } : {}),
        ...(override.model ? { model: override.model } : {}),
        ...(override.reasoningEffort !== undefined ? { reasoningEffort: override.reasoningEffort } : {})
      };
    });
  }

  /**
   * 设置/清除某席位(子代理会话)的模型覆盖。
   * @param sessionId 子代理 sessionId
   * @param provider 提供方路由
   * @param model 模型 id(null 表示清除覆盖恢复默认)
   * @param reasoningEffort 推理等级(可选)
   */
  set(sessionId, provider, model, reasoningEffort) {
    if (!sessionId) return false;
    if (provider && model) {
      this.overrides.set(sessionId, {
        provider,
        model,
        ...(reasoningEffort !== undefined ? { reasoningEffort } : {})
      });
    } else {
      this.overrides.delete(sessionId);
    }
    return true;
  }

  /**
   * 仅更新某席位的推理等级(保留 provider/model)。
   * @param reasoningEffort 推理等级 id;传空字符串/null 表示恢复默认(清除 effort 覆盖)
   */
  setEffort(sessionId, reasoningEffort) {
    if (!sessionId) return false;
    const cur = this.overrides.get(sessionId);
    const hasEffort = typeof reasoningEffort === 'string' && reasoningEffort.length > 0;
    if (cur) {
      if (hasEffort) {
        this.overrides.set(sessionId, { ...cur, reasoningEffort });
      } else {
        // 清除 effort,保留 provider/model(若有)
        const { reasoningEffort: _drop, ...rest } = cur;
        this.overrides.set(sessionId, rest);
      }
    } else if (hasEffort) {
      // 无模型覆盖时也记录 effort-only 条目:provider/model 为空,request 拦截只附加 effort
      this.overrides.set(sessionId, { provider: '', model: '', reasoningEffort });
    }
    return true;
  }

  /** 读取某席位的当前覆盖 */
  get(sessionId) {
    return this.overrides.get(sessionId);
  }

  /**
   * 列出所有可用模型(provider 分组,含推理等级),与 DSH 官方目录同构:
   * groups: [{ id, name, models: [{ id, name, description?, reasoning? }] }]
   */
  async listModels() {
    const llm = this.ctx.llm;
    if (!llm || typeof llm.listProviders !== 'function') return { groups: [], failures: [] };
    const providers = llm.listProviders();
    const catalog = await Promise.all(providers.map(async (provider) => {
      try {
        const models = await llm.listModels(provider.id);
        const entries = await Promise.all(models.map(async (model) => {
          let reasoning;
          try {
            const resolved = await llm.resolveModelInfo(provider.id, model.id);
            reasoning = resolved.reasoning === undefined ? undefined : {
              efforts: resolved.reasoning.efforts.map((effort) => ({
                id: effort.id,
                name: effort.name,
                ...(effort.description !== undefined ? { description: effort.description } : {})
              })),
              ...(resolved.reasoning.defaultEffort === undefined ? {} : { defaultEffort: resolved.reasoning.defaultEffort })
            };
          } catch {
            reasoning = undefined;
          }
          return {
            id: model.id,
            name: model.name,
            ...(model.description !== undefined ? { description: model.description } : {}),
            ...(reasoning !== undefined ? { reasoning } : {})
          };
        }));
        return {
          kind: 'group',
          group: {
            id: provider.id,
            name: provider.name,
            models: entries
          }
        };
      } catch (error) {
        return {
          kind: 'failure',
          failure: {
            id: provider.id,
            name: provider.name,
            message: error instanceof Error ? error.message : String(error)
          }
        };
      }
    }));
    return {
      groups: catalog.flatMap((item) => item.kind === 'group' ? [item.group] : []).filter((group) => group.models.length > 0),
      failures: catalog.flatMap((item) => item.kind === 'failure' ? [item.failure] : [])
    };
  }

  /** 插件卸载时清理监听 */
  dispose() {
    if (this._dispose) this._dispose();
  }
}
