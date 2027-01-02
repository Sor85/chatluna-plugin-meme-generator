# tests 说明

适用范围：`tests/`。同时遵守根 `AGENTS.md`；被测契约见 `src/AGENTS.md`。

- 使用 Vitest，在宿主 external 副本执行，不在源码目录安装依赖。`vitest.config.ts` 用 `@cordisjs/unyaml` 加载宿主 ui-client/schema-form 的 locale `.yml`：宿主控件文案来自 locale，客户端测试按文案或 `aria-label` 查找控件，不能把 yml 桩成空模块。
- 纯算法回归可保留源插件的用例；集成测试必须使用 v2 的真实 Cordis / Koishi 桥和工具服务，不能用旧 Context 的行为替代宿主验证。
- 后端协议使用本地模拟 HTTP 服务验证真实请求与响应，不访问真实群聊、真实表情库或公网服务。
- 临时目录、模拟服务器、插件 fiber 与计时器在结束时释放；不修改用户数据。
- 覆盖补全矩阵、随机权重与按会话隔离的去重（同会话排队不重复、跨会话互不排除、慢会话不阻塞其他会话）、按会话排除、命令前置提及、只读模板搜索、独立 XML 动作发送、输入验证和下载限制。
- 配置与平台数据只验证当前契约：旧兼容字段不出现在 Schema 和默认值中；提及、昵称与图片使用 Satori 标准字段和序列化，覆盖旧字段不被读取，不维护旧格式可用性测试。
- 命令回归穷举主命令、中文别名、前置提及、key 直触发与贴合参数的五开关组合；前置提及别名须保持排除、静默错误与单次发送，主命令开启或关闭时均保留中英文引号内文案的参数边界。主命令的提及只影响头像选择，不进入 `texts`，并保留引号参数和普通 `@` 文本。
- 关键词检索覆盖精确命中、多词合并、去重、结果数量、缓存刷新与取消；不依赖模型或外部检索服务。
- 动作测试调用真实注册的 run 与 Satori 会话；文件引用的 agent 只提供隔离的内存消息，不打开真实 session store。搜索不得触发生成或平台发送。
- 动作队列覆盖稳定会话键、同会话顺序、跨会话上限、公平轮转、取消及失败释放。HTTP 联调用可手动释放的生成屏障控制先后，不依赖睡眠时长；验证慢群不阻塞其他群、等待期间不创建执行超时。队列期限使用独立的假时钟验证过期不执行、数量上限、过期后的容量回收及已启动任务不受等待计时器影响。
- 列表图片与模板预览加载真实 `chatluna-plugin-takumi` 服务（`tests/helpers/host.ts` 同样加载），覆盖 emoji 只经传入的下载函数。
- 目录说明守卫检查根清单路径存在，所有子目录 AGENTS.md 都已登记。
- `templates.test.ts` 用记录型替身提供 `chatluna:webui`（只需 addEntry/state/action），验证注入提示的格式、排除与 WebUI 状态及预览缓存；预览渲染需真实可解码图片，使用夹具的 `validPng()` 与 `setPreview`，原 `PNG` 常量的 CRC 无效，只能用于不解码的场景。`template-field.test.tsx` 覆盖注入与排除两处选择器（均取自会话级 Schema），部分 mock `@chatluna/ui-client/client` 的 `useLive`/`callAction`（保留其余导出，宿主 schema-form 依赖 `flattenLocale` 等），并让 IntersectionObserver 立即可见、补上 jsdom 缺少的 `scrollIntoView`；全选与清空是图标按钮，按 `aria-label` 查找。
- `routing.test.ts` 通过 `host(config, { rules })` 加载真实 `@chatluna/routing`，`setup` 默认开启「按会话设置」；验证开关关闭时不注册命名空间、规则不生效而旧分群排除仍生效，命名空间注册与卸载、提示环境推导的路由（私聊缺用户时不匹配路由规则）、旧取值作为默认值、群规则覆盖全局、旧分群排除仅在规则未设置时生效、无前缀别名与注入模板按群选择。其余测试不传 `rules`，走无路由服务时只读插件配置的路径。
- `config-form.test.tsx` 用宿主 SchemaForm 渲染完整插件 `Config`，验证开关关闭时会话级分组各只有一个标题、开启时会话级分组与字段全部不显示；纯 Schema 检查无法发现宿主选分支的行为差异。
- 配置测试按「按会话设置」两种取值检查插件配置的可见分组：关闭时显示进程级与会话级全部分组，开启时只剩进程级分组；进程级与会话级字段不重叠且合起来（加隐藏的旧分群排除）覆盖 `defaultConfig`，切换开关不丢失会话级取值。
- `weight-table.test.tsx` 在 jsdom 内挂载真实 SchemaForm / ui-kit，验证权重编辑、开关、排序、增删、默认值与扩展释放；DOM 测试不等于浏览器视觉验收，不修改运行实例配置。
