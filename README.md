# dsh-roundtable 圆桌会议插件

在 DeepSeek Harness 中提供**圆桌会议**:1 个主模型 + N 个 worker 子代理 + M 个助手在"圆桌"视图标签页里公开讨论(楼层/时间戳/@提及),详细工作走 DSH 原生私聊(`send_message` / 子代理汇报)。

## 安装(推荐:官方一条命令)

插件是标准 **bundle 包**(包内自带 `cordis.patch.yml`),安装后自动并入 profile 的 include 树,**无需手动改任何配置文件**。需要 pnpm 在 PATH 上。

```bash
# 从 GitHub 安装(替换为你的仓库地址)
dsh plugin --profile web add github:你的用户名/dsh-roundtable

# 或本地目录安装(在仓库父目录执行)
dsh plugin --profile web add ./dsh-roundtable

# 若已发布到 npm
dsh plugin --profile web add dsh-roundtable
```

`dsh plugin` 会把参数转给 pnpm 在 profile 目录安装,然后自动把声明了 `dsh.bundle` 的包加进 profile 的 bundles 层。

**安装后不需要重启**:Harness 默认开启 HMR,`cordis.patch.yml` 被实时监控,保存/安装即热重载;Web 端只需刷新 `http://127.0.0.1:3080`,页签环出现"圆桌"标签。若热挂载异常,重启一次兜底。

> git 托管插件若带 prepare 脚本,pnpm 会要求先在 `<profile>/pnpm-workspace.yaml` 的 `allowBuilds` 里放行;本插件无构建脚本,不受影响。

## 手动安装(兜底,不依赖 pnpm)

1. 把 `dsh-roundtable` 整个文件夹拷入 profile 依赖目录:
   `C:\Users\GaiYa\.dsh\profiles\node_modules\dsh-roundtable\`
2. 在 `C:\Users\GaiYa\.dsh\profiles\web\cordis.patch.yml` 顶层数组加:

```yaml
- insert:
    - id: roundtable
      name: 'dsh-roundtable'
```

3. 刷新页面(或重启 Harness)。

## 用法

- **创建会议**:让主模型调用 `round_table(action: "create", topic: "议题", workers: 10, assistants: 2)`。可传 `models: [{seatId: "Asst-1", model: "..."}]` 给指定席位换模型、`labels` 改展示名。
- **发言**:参会 AI 调 `roundtable_post(text: "...")`(可 `@AI-3` 提及);人类在圆桌页签发言框直接发。
- **查状态**:`roundtable_state` 查看会议与最近楼层。
- **结束**:主模型调 `round_table(action: "end", meeting_id: "...")`。

## 设计要点

- **双通道**:圆桌 = 插件公开广播;私聊 = DSH 原生(`send_message`/`reportFrom`),插件不拦截。
- **来源标识三层**:系统提示词"圆桌公约" + 消息格式头 `〔圆桌会议〕` + `MessageSource.kind='roundtable'`。
- **存储**:数据只进 `ctx.storageDomain`($DSH_HOME/storages),**不写会话日志**(避免 DSH 持久化白名单拒绝自定义事件导致会话无法恢复)。
- **UI**:`conversation.view` 槽位的"圆桌"标签页,数据走插件自建 `/roundtable` HTTP + SSE。

## 配置项

| 配置 | 默认 | 说明 |
|---|---|---|
| `provider` | `spawn` | 拉起子代理的 provider |
| `deliverWindowMs` | 2000 | 同一参会人消息合并投递窗口 |
| `digestFloorCount` | 5 | 摘要附带的最近楼层数 |
| `busyAwareMerge` | true | 忙闲感知合并:接收方正在忙(running/有排队)时,后续消息合并为一条,空闲后投递 |
| `busyMaxWaitMs` | 30000 | 接收方持续忙碌时挂起合并的最大时长,超时强制投递 |
| `maxMessageLength` | 2000 | 单条发言上限 |
| `maxSeats` | 32 | 单会议席位上限 |
| `defaultWorkers` / `defaultAssistants` | 10 / 2 | 默认席位 |
| `maxRatePerMinute` | 10 | 每人每分钟发言上限(0=不限) |
| `keepChildrenAfterEnd` | true | 会议结束是否保留子代理(便于后续分配任务) |
| `deliverEnabled` | true | 是否投递通知(测试可关) |
| `routePath` | `/roundtable` | HTTP/SSE 路由前缀 |

## 已知限制(当前版本)

- 会议子代理由插件直接 `startContinuable` 拉起;重启后进行中的会议无法自动续会(需重新创建)。
- 会话头部"圆桌"按钮(切到圆桌标签页)已实现;私聊聚合标签页、纪要导出在路线图(M4)。
- 素材:当前为 `assets/圆桌.png` + `assets/头像.png`;动图/音效按方案 05 的 manifest 结构预留(`tableGif`/`sounds` 字段)。

## 实现说明(给开发者)

- 节点端路由注册**必须包在 `ctx.effect` 内**(与 `dsh-client-modules` 的 `/plugins` 同款写法),直接调用 `webServer.register` 在真实环境不会生效——已在隔离 Harness 实例中实测确认。
- 存储用 `ctx.storageDomain.open(spec)` 返回的 `Domain`,表句柄经 **`domain.table(name)` 方法**获取(不是 `domain.tables.<name>`)。
- 本地测试:`smoke-roundtable.mjs`(纯逻辑)+ `integration-roundtable.mjs`(mock ctx 全链路),需要工作区 `node_modules` junction 指向 profile 依赖。
