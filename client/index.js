/**
 * dsh-roundtable 客户端 bundle(手写,无构建链)。
 * 格式:window.__ModuleLoader__.load({id, factory}) — 惰性 CJS。
 * 注册:conversation.view 槽位中的 "圆桌" 视图标签页。
 * 数据:同源 /roundtable HTTP + EventSource(SSE),不依赖会话事件。
 * 布局:左侧中央为圆桌大图,右侧为聊天消息流;席位头像按模型匹配 AI 图标。
 */
window.__ModuleLoader__.load({
  id: 'dsh-roundtable',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var react = require('react');

    // ── CSS 注入 ──────────────────────────────────────────────
    var CSS = [
      // viewArea 容器 min-height:auto 不可收缩,故用视口高度直接约束;整体高度调小(顶部/底部留白更多)
      '.rt-root{display:flex;flex-direction:column;gap:12px;padding:16px;height:min(calc(100vh - 300px), 80vh);min-height:0;box-sizing:border-box;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#e6e6e6)}',
      '.rt-header{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:none}',
      '.rt-badge{padding:2px 10px;border-radius:999px;font-size:12px;background:var(--dsw-alias-state-business-primary,#3b82f6);color:#fff}',
      '.rt-badge.ended{background:var(--dsw-alias-label-dimmed,#666)}',
      '.rt-topic{font-weight:600}',
      '.rt-hint{color:var(--dsw-alias-label-tertiary,#999);padding:24px 0;text-align:center}',
      '.rt-main{display:flex;gap:16px;flex:1;min-height:0}',
      '.rt-stage{flex:1;min-width:0;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden}',
      // 场景:高度撑满可用区域,宽高比 1:1,图片按高度定尺寸 → 与面板等高
      '.rt-scene{position:relative;height:100%;max-height:640px;aspect-ratio:1;max-width:100%;margin:auto}',
      // 头像定位基准:与桌子严格重合的正方形(占场景高 92%,留边给头像,aspect-ratio 保证正方形)
      '.rt-table-wrap{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);height:92%;aspect-ratio:1}',
      '.rt-table{position:absolute;left:0;top:0;width:100%;height:100%;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.35)}',
      '.rt-table.placeholder{background:radial-gradient(circle,#3a4a5f,#22303f);border:1px solid var(--dsw-alias-border-l2,#333)}',
      '.rt-seat{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;width:56px;text-align:center}',
      '.rt-avatar{width:44px;height:44px;border-radius:50%;object-fit:cover;border:2px solid var(--dsw-alias-border-l2,#444);background:var(--dsw-alias-bg-module-platform,#1c2733)}',
      '.rt-avatar.placeholder{border-style:dashed}',
      '.rt-seatname{font-size:10px;line-height:14px;color:var(--dsw-alias-label-secondary,#bbb);max-width:56px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.rt-side{flex:none;width:760px;display:flex;flex-direction:column;gap:10px;min-height:0;background:var(--dsw-alias-bg-module-platform,#1c2733);border:1px solid var(--dsw-alias-border-l2,#333);border-radius:12px;padding:10px;box-sizing:border-box}',
      '.rt-roster{flex:none;width:400px;display:flex;flex-direction:column;gap:6px;min-height:0;background:var(--dsw-alias-bg-module-platform,#1c2733);border:1px solid var(--dsw-alias-border-l2,#333);border-radius:12px;padding:10px;box-sizing:border-box}',
      '.rt-roster-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#bbb);padding-bottom:4px;border-bottom:1px solid var(--dsw-alias-border-l2,#333);flex:none}',
      '.rt-member{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:var(--dsw-alias-bg-module-l2,#22303f)}',
      '.rt-member.active{outline:1px solid var(--dsw-alias-state-business-primary,#3b82f6)}',
      '.rt-member-avatar{width:28px;height:28px;border-radius:50%;object-fit:cover;border:1px solid var(--dsw-alias-border-l2,#444);background:var(--dsw-alias-bg-module-platform,#1c2733);flex:none}',
      '.rt-member-avatar.placeholder{background:var(--dsw-alias-bg-module-l2,#22303f)}',
      '.rt-member-name{font-size:12px;color:var(--dsw-alias-label-primary,#e6e6e6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}',
      '.rt-member-model-btn{flex:none;font-size:11px;color:var(--dsw-alias-state-business-primary,#3b82f6);background:transparent;border:1px solid var(--dsw-alias-border-l2,#444);border-radius:6px;padding:2px 8px;cursor:pointer}',
      '.rt-member-model-btn:hover,.rt-member-model-btn.active{border-color:var(--dsw-alias-state-business-primary,#3b82f6)}',
      '.rt-member-model-btn.disabled{opacity:.5;cursor:default}',
      '.rt-member-model-err{flex:none;font-size:12px;color:var(--dsw-alias-state-error-primary,#ef4444);cursor:help}',
      '.rt-model-wrap{position:relative;flex:none}',
      '.rt-model-menu{position:absolute;right:0;top:calc(100% + 4px);z-index:50;min-width:220px;max-width:280px;max-height:320px;overflow-y:auto;background:var(--dsw-alias-bg-module-platform,#1c2733);border:1px solid var(--dsw-alias-border-l2,#444);border-radius:10px;padding:6px;box-shadow:0 8px 30px rgba(0,0,0,.45)}',
      '.rt-model-cell{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;cursor:pointer;font-size:12px}',
      '.rt-model-cell:hover{background:var(--dsw-alias-bg-module-l2,#22303f)}',
      '.rt-model-cell-label{color:var(--dsw-alias-label-primary,#e6e6e6)}',
      '.rt-model-cell-value{color:var(--dsw-alias-label-tertiary,#999);max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.rt-model-back{padding:4px 10px 8px;font-size:11px;color:var(--dsw-alias-label-tertiary,#999);cursor:pointer;border-bottom:1px solid var(--dsw-alias-border-l2,#333);margin-bottom:4px}',
      '.rt-model-back:hover{color:var(--dsw-alias-state-business-primary,#3b82f6)}',
      '.rt-model-group{padding:6px 10px 2px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary,#bbb)}',
      '.rt-model-option{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border-radius:6px;cursor:pointer;font-size:12px;color:var(--dsw-alias-label-primary,#e6e6e6)}',
      '.rt-model-option:hover{background:var(--dsw-alias-bg-module-l2,#22303f)}',
      '.rt-model-option.selected{color:var(--dsw-alias-state-business-primary,#3b82f6)}',
      '.rt-model-option-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.rt-model-option-effort{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary,#999);background:var(--dsw-alias-bg-module-platform,#1c2733);border-radius:999px;padding:1px 8px;margin-left:6px}',
      '.rt-model-option-desc{color:var(--dsw-alias-label-tertiary,#999);font-size:11px;margin-left:8px;flex:none}',
      '.rt-model-check{flex:none;color:var(--dsw-alias-state-business-primary,#3b82f6)}',
      '.rt-model-status{padding:12px;text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary,#999)}',
      '.rt-floors{display:flex;flex-direction:column;gap:8px;overflow-y:auto;flex:1;min-height:0}',
      '.rt-floor{display:flex;flex-direction:column;gap:3px;padding:8px 10px;border-radius:10px;background:var(--dsw-alias-bg-module-l2,#22303f)}',
      '.rt-floor.mine{background:var(--dsw-alias-state-business-primary,#3b82f6);color:#fff}',
      '.rt-meta{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary,#999)}',
      '.rt-floor.mine .rt-meta{color:rgba(255,255,255,.85)}',
      '.rt-body{flex:1;white-space:pre-wrap;word-break:break-word}',
      '.rt-at{font-weight:700;text-decoration:underline}',
      '.rt-system{text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary,#999);padding:2px 0}',
      '.rt-composer{display:flex;gap:8px;flex:none}',
      '.rt-input{flex:1;min-height:36px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,#444);background:var(--dsw-alias-bg-module-platform,#1c2733);color:inherit;padding:6px 10px;font:inherit}',
      '.rt-send{border:0;border-radius:8px;padding:0 16px;background:var(--dsw-alias-state-business-primary,#3b82f6);color:#fff;cursor:pointer;font:inherit}',
      '.rt-send:disabled{opacity:.5;cursor:default}',
      '.rt-err{color:var(--dsw-alias-state-error-primary,#ef4444);font-size:12px}'
    ].join('\n');
    if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css="dsh-roundtable"]') === null) {
      var tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-roundtable';
      tag.dataset.pluginCss = 'dsh-roundtable';
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    // ── 工具函数 ──────────────────────────────────────────────
    function fmtTime(ts) {
      var d = new Date(ts);
      var p = function (n) { return String(n).padStart(2, '0'); };
      return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }

    async function fetchJson(url, opts) {
      var res = await fetch(url, opts);
      if (!res.ok) {
        var body = null;
        try { body = await res.json(); } catch (e) { /* 忽略 */ }
        throw new Error((body && body.error) || ('HTTP ' + res.status));
      }
      return res.json();
    }

    /** 纯文本渲染(@ 与普通文本同等显示,不做特殊高亮/标注) */
    function renderText(text) {
      return String(text);
    }

    /** 按席位模型匹配 AI 图标:modelIcons 键为模型名子串,命中即用;未命中回退默认头像 */
    function seatAvatarUrl(seat, manifest) {
      var model = String(seat.model || seat.provider || '').toLowerCase();
      var icons = manifest && manifest.modelIcons ? manifest.modelIcons : {};
      for (var key in icons) {
        if (icons.hasOwnProperty(key) && model.indexOf(key.toLowerCase()) !== -1) {
          return '/roundtable/assets/' + encodeURIComponent(icons[key]);
        }
      }
      if (manifest && manifest.avatar) {
        return '/roundtable/assets/' + encodeURIComponent(manifest.avatar);
      }
      return null;
    }

    // ── 数据层:HTTP + SSE ─────────────────────────────────────
    function subscribeSse(meetingId, onFloor, onStatus) {
      var es = new EventSource('/roundtable/meetings/' + encodeURIComponent(meetingId) + '/stream');
      es.addEventListener('floor', function (e) {
        try { onFloor(JSON.parse(e.data)); } catch (err) { /* 忽略坏帧 */ }
      });
      es.addEventListener('status', function (e) {
        try { onStatus(JSON.parse(e.data)); } catch (err) { /* 忽略坏帧 */ }
      });
      return es;
    }

    // ── 组件 ──────────────────────────────────────────────────
    function TableScene(props) {
      var meeting = props.meeting;
      var manifest = props.manifest;
      var seats = (meeting.seats || []).filter(function (s) { return s.active; });
      var n = seats.length;
      var tableUrl = manifest && manifest.table ? '/roundtable/assets/' + encodeURIComponent(manifest.table) : null;

      var avatars = seats.map(function (seat, i) {
        var angle = (i / n) * Math.PI * 2 - Math.PI / 2;
        // 横向椭圆排列:水平半径 45%、垂直半径 30%(相对桌子容器),上下扁、贴合圆桌图片
        var x = 50 + 45 * Math.cos(angle);
        var y = 50 + 30 * Math.sin(angle);
        var url = seatAvatarUrl(seat, manifest);
        return react.createElement('div', {
          key: seat.seatId,
          className: 'rt-seat',
          style: { left: x + '%', top: y + '%' }
        }, [
          url
            ? react.createElement('img', { key: 'a', className: 'rt-avatar', src: url, alt: seat.seatId, title: seat.seatId + ' ' + seat.label + (seat.model ? ' (' + seat.model + ')' : '') })
            : react.createElement('div', { key: 'a', className: 'rt-avatar placeholder', title: seat.seatId }),
          react.createElement('div', { key: 'n', className: 'rt-seatname' }, seat.seatId)
        ]);
      });

      return react.createElement('div', { className: 'rt-table-wrap' }, [
        tableUrl
          ? react.createElement('img', { key: 't', className: 'rt-table', src: tableUrl, alt: '圆桌' })
          : react.createElement('div', { key: 't', className: 'rt-table placeholder' }),
        avatars
      ]);
    }

    function FloorRow(props) {
      var f = props.floor;
      var mine = props.mine;
      if (f.kind === 'system') {
        return react.createElement('div', { className: 'rt-system' }, f.text);
      }
      return react.createElement('div', { className: 'rt-floor' + (mine ? ' mine' : '') }, [
        react.createElement('div', { key: 'm', className: 'rt-meta' },
          '#' + f.floor + '  ' + f.from.seatId + '  ' + fmtTime(f.ts)),
        react.createElement('div', { key: 'b', className: 'rt-body' }, renderText(f.text))
      ]);
    }

    function Composer(props) {
      var meeting = props.meeting;
      var onPosted = props.onPosted;
      var onError = props.onError;
      var valueState = react.useState('');
      var value = valueState[0];
      var setValue = valueState[1];
      var busyState = react.useState(false);
      var busy = busyState[0];
      var setBusy = busyState[1];

      function send() {
        var text = value.trim();
        if (!text) return;
        setBusy(true);
        fetchJson('/roundtable/meetings/' + encodeURIComponent(meeting.meetingId) + '/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: text })
        }).then(function () {
          setValue('');
          setBusy(false);
          if (onPosted) onPosted();
        }).catch(function (e) {
          setBusy(false);
          if (onError) onError(String(e));
        });
      }

      return react.createElement('div', { className: 'rt-composer' }, [
        react.createElement('input', {
          key: 'i',
          className: 'rt-input',
          placeholder: '以"你(Human)"的身份在圆桌上发言…(@席位ID 提及)',
          value: value,
          disabled: busy,
          onChange: function (e) { setValue(e.target.value); },
          onKeyDown: function (e) { if (e.key === 'Enter' && !e.shiftKey) send(); }
        }),
        react.createElement('button', { key: 'b', className: 'rt-send', disabled: busy, onClick: send }, busy ? '…' : '发送')
      ]);
    }

    /** 单个 AI 成员的模型切换菜单(官方同款两级:模型选择 / 推理等级;DSH 自带选择器不支持子代理,故自绘) */
    function ModelPicker(props) {
      var meetingId = props.meetingId;
      var seat = props.seat;
      var pickerState = react.useState({ open: false, pane: 'root', groups: null, busy: false, err: null });
      var p = pickerState[0];
      var setP = pickerState[1];
      var rootRef = react.useRef(null);

      function load() {
        setP(Object.assign({}, p, { busy: true, err: null }));
        fetchJson('/roundtable/meetings/' + encodeURIComponent(meetingId) + '/models')
          .then(function (data) {
            setP(Object.assign({}, p, { groups: data.groups || [], busy: false, err: null }));
          })
          .catch(function (e) {
            setP(Object.assign({}, p, { groups: null, busy: false, err: String(e) }));
          });
      }

      function open() {
        setP({ open: true, pane: 'root', groups: p.groups, busy: p.busy, err: p.err });
        if (!p.groups && !p.busy) load();
      }
      function close() {
        setP(Object.assign({}, p, { open: false, pane: 'root' }));
      }
      function go(pane) {
        setP(Object.assign({}, p, { pane: pane }));
      }

      // 点击外部关闭
      react.useEffect(function () {
        if (!p.open) return;
        function onDocClick(e) {
          if (rootRef.current && !rootRef.current.contains(e.target)) close();
        }
        document.addEventListener('mousedown', onDocClick);
        return function () { document.removeEventListener('mousedown', onDocClick); };
      }, [p.open]);

      function chooseModel(provider, model, defaultEffort) {
        var payload = { provider: provider, model: model };
        if (defaultEffort !== undefined) payload.reasoningEffort = defaultEffort;
        setP(Object.assign({}, p, { busy: true }));
        fetchJson('/roundtable/meetings/' + encodeURIComponent(meetingId) + '/seats/' + encodeURIComponent(seat.seatId) + '/model', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).then(function () {
          setP(Object.assign({}, p, { busy: false, open: false, pane: 'root' }));
          if (props.onChanged) props.onChanged();
        }).catch(function (e) {
          setP(Object.assign({}, p, { busy: false, err: String(e) }));
        });
      }

      function chooseEffort(effort) {
        setP(Object.assign({}, p, { busy: true }));
        fetchJson('/roundtable/meetings/' + encodeURIComponent(meetingId) + '/seats/' + encodeURIComponent(seat.seatId) + '/effort', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reasoningEffort: effort })
        }).then(function () {
          setP(Object.assign({}, p, { busy: false, open: false, pane: 'root' }));
          if (props.onChanged) props.onChanged();
        }).catch(function (e) {
          setP(Object.assign({}, p, { busy: false, err: String(e) }));
        });
      }

      var cur = seat.model || '';
      var curEffort = seat.reasoningEffort;
      var curProvider = seat.provider || '';
      // 当前模型对应的 reasoning 元数据:按 provider+model 双条件匹配(多个提供方同名模型可区分)
      var curModel = null;
      var groups = p.groups || [];
      groups.forEach(function (g) {
        if (curProvider && g.id !== curProvider) return;
        g.models.forEach(function (m) {
          if (m.id === cur) { curModel = m; curProvider = g.id; }
        });
      });
      var reasoning = curModel && curModel.reasoning ? curModel.reasoning : null;
      // 当前推理等级显示名:无自定义 effort → Default(官方同款);有 → 该等级名
      var effName = 'Default';
      if (reasoning && curEffort) {
        var foundEff = reasoning.efforts.find(function (e) { return e.id === curEffort; });
        effName = foundEff ? foundEff.name : curEffort;
      }
      var triggerLabel = cur;
      if (effName) triggerLabel = cur + ' · ' + effName;

      // 触发按钮(官方同款:模型名 · 推理等级)
      var trigger = react.createElement('button', {
        className: 'rt-member-model-btn' + (p.open ? ' active' : ''),
        title: '切换该成员模型(当前:' + triggerLabel + ')',
        onClick: function () { if (p.open) close(); else open(); }
      }, triggerLabel || '模型');

      if (!p.open) return trigger;

      // 菜单
      var menu = null;
      if (p.pane === 'root') {
        menu = react.createElement('div', { className: 'rt-model-menu' }, [
          react.createElement('div', { key: 'm', className: 'rt-model-cell', onClick: function () { go('model'); } }, [
            react.createElement('span', { key: 'l', className: 'rt-model-cell-label' }, 'Model'),
            react.createElement('span', { key: 'v', className: 'rt-model-cell-value' }, triggerLabel || 'Select model')
          ]),
          reasoning
            ? react.createElement('div', { key: 'e', className: 'rt-model-cell', onClick: function () { go('effort'); } }, [
              react.createElement('span', { key: 'l', className: 'rt-model-cell-label' }, 'Effort'),
              react.createElement('span', { key: 'v', className: 'rt-model-cell-value' }, effName || 'Default')
            ])
            : null
        ]);
      } else if (p.pane === 'model') {
        var modelItems = [];
        if (p.busy && !groups.length) {
          modelItems.push(react.createElement('div', { key: 'busy', className: 'rt-model-status' }, 'Refreshing model list…'));
        } else if (groups.length === 0) {
          modelItems.push(react.createElement('div', { key: 'empty', className: 'rt-model-status' }, p.err || 'No models available.'));
        }
        groups.forEach(function (g) {
          modelItems.push(react.createElement('div', { key: g.id, className: 'rt-model-group' }, g.name));
          g.models.forEach(function (m) {
            // 勾选必须 provider+model 双条件匹配(多个提供方同名模型可区分,官方同款)
            var selected = g.id === curProvider && m.id === cur;
            // 每个模型行的推理强度:默认等级名(若无则标注不支持)
            var mEffName = null;
            if (m.reasoning) {
              var mFound = m.reasoning.efforts.find(function (e) { return e.id === m.reasoning.defaultEffort; });
              mEffName = mFound ? mFound.name : (m.reasoning.efforts[0] ? m.reasoning.efforts[0].name : null);
            }
            modelItems.push(react.createElement('div', {
              key: g.id + '|' + m.id,
              className: 'rt-model-option' + (selected ? ' selected' : ''),
              title: m.description || m.name,
              onClick: function () { chooseModel(g.id, m.id, m.reasoning && m.reasoning.defaultEffort); }
            }, [
              react.createElement('span', { key: 'n', className: 'rt-model-option-name' }, m.name),
              mEffName
                ? react.createElement('span', { key: 'e', className: 'rt-model-option-effort' }, 'Reasoning:' + mEffName)
                : null,
              selected ? react.createElement('span', { key: 'c', className: 'rt-model-check' }, '✓') : null
            ]));
          });
        });
        menu = react.createElement('div', { className: 'rt-model-menu' }, [
          react.createElement('div', { key: 'back', className: 'rt-model-back', onClick: function () { go('root'); } }, '← Back'),
          modelItems
        ]);
      } else {
        var effortItems = [];
        // Default 选项:恢复提供商默认推理等级(官方同款文案)
        var isDefault = !curEffort;
        effortItems.push(react.createElement('div', {
          key: 'provider-default',
          className: 'rt-model-option' + (isDefault ? ' selected' : ''),
          onClick: function () { chooseEffort(''); }
        }, [
          react.createElement('span', { key: 'n', className: 'rt-model-option-name' }, 'Default'),
          isDefault ? react.createElement('span', { key: 'c', className: 'rt-model-check' }, '✓') : null
        ]));
        if (!reasoning || !reasoning.efforts || reasoning.efforts.length === 0) {
          effortItems.push(react.createElement('div', { key: 'none', className: 'rt-model-status' }, 'This model provides no reasoning effort levels.'));
        }
        (reasoning && reasoning.efforts ? reasoning.efforts : []).forEach(function (eff) {
          var selected = eff.id === curEffort;
          effortItems.push(react.createElement('div', {
            key: eff.id,
            className: 'rt-model-option' + (selected ? ' selected' : ''),
            onClick: function () { chooseEffort(eff.id); }
          }, [
            react.createElement('span', { key: 'n', className: 'rt-model-option-name' }, eff.name),
            eff.description ? react.createElement('span', { key: 'd', className: 'rt-model-option-desc' }, eff.description) : null,
            selected ? react.createElement('span', { key: 'c', className: 'rt-model-check' }, '✓') : null
          ]));
        });
        menu = react.createElement('div', { className: 'rt-model-menu' }, [
          react.createElement('div', { key: 'back', className: 'rt-model-back', onClick: function () { go('root'); } }, '← Back'),
          effortItems
        ]);
      }

      return react.createElement('div', { ref: rootRef, className: 'rt-model-wrap' }, [trigger, menu]);
    }

    /** 成员列表面板:主模型永远在最上方,其余席位随后 */
    function Roster(props) {
      var meeting = props.meeting;
      var manifest = props.manifest;
      var seats = (meeting.seats || []).filter(function (s) { return s.active; });
      // 排序:main 置顶,其次 worker/assistant(按 seatId),human 最后
      var order = { main: 0, worker: 1, assistant: 2, human: 3 };
      seats.sort(function (a, b) {
        var oa = order[a.role] ?? 9;
        var ob = order[b.role] ?? 9;
        if (oa !== ob) return oa - ob;
        return String(a.seatId).localeCompare(String(b.seatId));
      });
      var items = seats.map(function (seat) {
        var url = seatAvatarUrl(seat, manifest);
        var switchable = seat.role === 'worker' || seat.role === 'assistant';
        return react.createElement('div', {
          key: seat.seatId,
          className: 'rt-member' + (seat.role === 'main' ? ' active' : ''),
          title: seat.seatId + ' ' + seat.label + (seat.model ? ' (' + seat.model + ')' : '')
        }, [
          url
            ? react.createElement('img', { key: 'a', className: 'rt-member-avatar', src: url, alt: seat.seatId })
            : react.createElement('div', { key: 'a', className: 'rt-member-avatar placeholder' }),
          react.createElement('span', { key: 'n', className: 'rt-member-name' }, seat.label + ' (' + seat.seatId + ')'),
          switchable
            ? react.createElement(ModelPicker, {
              key: 'm',
              meetingId: meeting.meetingId,
              seat: seat,
              onChanged: props.onChanged
            })
            : null
        ]);
      });
      return react.createElement('div', { className: 'rt-roster' }, [
        react.createElement('div', { key: 't', className: 'rt-roster-title' }, '成员'),
        items
      ]);
    }

    function RoundTableView(props) {
      var sessionId = props.sessionId;
      var state = react.useState({ phase: 'loading', meeting: null, manifest: null, error: null });
      var s = state[0];
      var setState = state[1];

      react.useEffect(function () {
        var alive = true;
        var es = null;
        setState({ phase: 'loading', meeting: null, manifest: null, error: null });

        // 素材 manifest(失败则无素材兜底);no-store 避免缓存旧版图标映射
        fetch('/roundtable/assets/manifest.json', { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; })
          .then(function (manifest) {
            if (!alive) return;
            return fetchJson('/roundtable/meetings?session=' + encodeURIComponent(sessionId))
              .then(function (list) {
                if (!alive) return;
                if (!list || list.length === 0) {
                  setState({ phase: 'empty', meeting: null, manifest: manifest, error: null });
                  return;
                }
                var pick = list.find(function (m) { return m.status === 'discussing'; }) || list[list.length - 1];
                return fetchJson('/roundtable/meetings/' + encodeURIComponent(pick.meetingId))
                  .then(function (meeting) {
                    if (!alive) return;
                    setState({ phase: 'ready', meeting: meeting, manifest: manifest, error: null });
                    es = subscribeSse(meeting.meetingId, function (floor) {
                      setState(function (prev) {
                        if (prev.phase !== 'ready') return prev;
                        var floors = prev.meeting.floors;
                        if (floors.some(function (f) { return f.floor === floor.floor; })) return prev;
                        var next = {
                          phase: 'ready',
                          meeting: Object.assign({}, prev.meeting, { floors: floors.concat([floor]).sort(function (a, b) { return a.floor - b.floor; }) }),
                          manifest: prev.manifest,
                          error: null
                        };
                        return next;
                      });
                    }, function (ev) {
                      setState(function (prev) {
                        if (prev.phase !== 'ready') return prev;
                        return Object.assign({}, prev, {
                          meeting: Object.assign({}, prev.meeting, { status: ev.status })
                        });
                      });
                    });
                  });
              });
          })
          .catch(function (e) {
            if (alive) setState({ phase: 'empty', meeting: null, manifest: null, error: String(e) });
          });

        return function () {
          alive = false;
          if (es) es.close();
        };
      }, [sessionId]);

      if (s.phase === 'loading') {
        return react.createElement('div', { className: 'rt-root' }, react.createElement('div', { className: 'rt-hint' }, '加载圆桌…'));
      }
      if (s.phase === 'empty') {
        return react.createElement('div', { className: 'rt-root' }, [
          react.createElement('div', { key: 'h', className: 'rt-hint' },
            s.error ? ('圆桌加载失败:' + s.error) : '本会话还没有圆桌会议。请让主模型调用 round_table 工具创建会议(议题、worker/assistant 数量、per-seat 模型)。'),
          react.createElement('div', { key: 'x', className: 'rt-hint' }, '创建后,这里会出现圆桌画面与发言流。')
        ]);
      }

      var meeting = s.meeting;
      var discussing = meeting.status === 'discussing';
      return react.createElement('div', { className: 'rt-root' }, [
        react.createElement('div', { key: 'head', className: 'rt-header' }, [
          react.createElement('span', { key: 'b', className: 'rt-badge' + (discussing ? '' : ' ended') },
            discussing ? '讨论中' : meeting.status),
          react.createElement('span', { key: 't', className: 'rt-topic' }, meeting.topic),
          react.createElement('span', { key: 'f', className: 'rt-hint' }, '共 ' + meeting.floors.length + ' 楼')
        ]),
        react.createElement('div', { key: 'main', className: 'rt-main' }, [
          react.createElement(Roster, {
            key: 'roster',
            meeting: meeting,
            manifest: s.manifest,
            onChanged: function () {
              // 切换模型后刷新会议数据(头像/模型名随之更新)
              fetchJson('/roundtable/meetings/' + encodeURIComponent(meeting.meetingId))
                .then(function (fresh) {
                  setState(function (prev) {
                    if (prev.phase !== 'ready') return prev;
                    return Object.assign({}, prev, { meeting: fresh });
                  });
                })
                .catch(function () { /* 忽略刷新失败 */ });
            }
          }),
          react.createElement('div', { key: 'stage', className: 'rt-stage' },
            react.createElement(TableScene, { meeting: meeting, manifest: s.manifest })),
          react.createElement('div', { key: 'side', className: 'rt-side' }, [
            react.createElement('div', { key: 'floors', className: 'rt-floors' },
              meeting.floors.map(function (f) {
                return react.createElement(FloorRow, { key: f.floor, floor: f, mine: f.from.seatId === 'Human' });
              })),
            discussing
              ? react.createElement(Composer, {
                key: 'composer',
                meeting: meeting,
                onPosted: function () { /* 新楼层经 SSE 到达 */ },
                onError: function (msg) { /* 简单忽略;可在后续版本提示 */ void msg; }
              })
              : null
          ])
        ])
      ]);
    }

    // ── 会话头部按钮:点击切到"圆桌"视图标签页 ──────────────
    // ── 客户端插件契约 ────────────────────────────────────────
    var inject = ['slots'];

    function apply(ctx) {
      ctx.slots.inject('conversation.view', function () {
        return ctx.slots.register({
          name: 'conversation.view',
          id: 'roundtable',
          order: 10,
          label: '圆桌'
        }, RoundTableView);
      });
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
