# client 说明

适用范围：`client/`。同时遵守根 `AGENTS.md`；配置契约见 `src/AGENTS.md`，回归测试见 `tests/AGENTS.md`。

- 只注册 `meme-generator:weights`、`meme-generator:templates` 与 `meme-generator:excluded-templates` 数组渲染器，不注册通用 `array/table`，不新增设置路由或独立保存接口，避免影响其他插件。扩展按角色匹配，不判断 `formId`：三种角色的字段随「按会话设置」开关出现在插件设置表单，或对话设置的会话级表单（`formId` 为 `routing:meme-generator`），两处行为一致。
- `template-field.tsx` 复用宿主 `PickerListField` 的网格布局（与 OneBot 可用表情同一组件），数据来自 `useLive('meme-generator.templates')`，只保存模板 key 数组。注入模板不开启 `bulk`：全选会把数百个模板写进模型提示；排除模板开启 `bulk`，便于全选后保留少数模板。预览用 IntersectionObserver 在进入视口时通过 `callAction` 请求，模块级缓存按 key 去重并限制 6 个并发；失败从缓存移除，下次挂载重试。
- 通过 `registerReactFormExtension` 注册并由 Cordis `ctx.effect` 注销；服务端可选注入 `chatluna_webui` 加载客户端，不让命令依赖 WebUI。
- 表格与按钮复用 `@chatluna/ui-kit`，单元格调用 SchemaForm 的 `render(..., { embedded: true })`，保留宿主校验和控件行为。外层使用 `extensionProps` 保留整组恢复默认、撤销与 JSON 编辑。
- 不改变数组数据语义：保留顺序、重复类别、零权重、空数组及未知字段；编辑只通过 `onChange` 交回宿主保存。新增行显式填入子字段默认值，避免必填类别仅显示而未保存。
- 表格根容器显式指定字号与行高。横向溢出沿用宿主 Table 容器；不覆盖宿主滚动条、指针或弹窗行为。图标沿用宿主 Lucide。
- 客户端由宿主 `chatluna-webui` 构建到 `dist`，源码目录不生成产物。`@chatluna/ui-client` 即使没有直接 import 也必须保留为开发依赖：宿主 `packages/ui/client/src/yakumo.ts` 用它识别需要构建客户端的工作区。新增 Tailwind 类名后完整重启宿主再验证。
