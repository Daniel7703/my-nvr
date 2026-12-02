# Tasks

## 1. 抽取共享开关列表

- [x] 1.1 新建 `web/src/components/config-form/theme/widgets/EntitySwitches.tsx`，从 `SwitchesWidget.tsx` 提取折叠容器、已选数量摘要、搜索框、开关行和空状态，保留 `allowCustomEntries` 行为；验证 `cd web && npm run build` 通过。
- [x] 1.2 将 `SwitchesWidget` 改为 `EntitySwitches` 的 RJSF 适配层，保持现有 props、formContext 读取和 `onChange` 语义不变；验证区域、音频标签等已有开关设置在浏览器中仍能展开、搜索、切换和保存。

## 2. 统一标签候选与流量统计字段

- [x] 2.1 新建 `web/src/components/config-form/theme/widgets/objectLabelOptions.ts`，实现模型 labelmap、全局与摄像头 `objects.track`、额外标签的合并去重和按翻译名称排序，并导出供两个组件复用的纯函数；验证 `cd web && npx tsc --noEmit` 通过。
- [x] 2.2 改造 `ObjectLabelSwitchesWidget.tsx` 复用候选函数，同时保留从 formContext 的 `cameraValue`、`globalValue`、`formData` 提取未保存追踪标签的行为；验证目标追踪设置页仍显示模型标签和当前表单中新增的标签。
- [x] 2.3 改造 `FlowLinesField.tsx`，将活动计数线的逗号分隔 `Input` 替换为 `EntitySwitches`，候选标签传入 `fullConfig`、`fullCameraConfig` 和当前摄像头所有计数线标签，历史字符串标签归一化为数组，并为容器增加 `data-testid="flow-line-labels"`；验证切换摄像头和计数线时开关状态跟随当前线，全部关闭后保存空数组。
- [x] 2.4 扩展 `web/e2e/specs/settings/flow-counting.spec.ts`，覆盖折叠摘要、搜索、开关切换、未知标签保留、空选择保存和保存载荷为数组；验证 `cd web && npx playwright test --config e2e/playwright.config.ts e2e/specs/settings/flow-counting.spec.ts --project=desktop` 通过。

## 3. 文案与文档

- [x] 3.1 更新 `web/public/locales/en/views/settings.json` 与 `zh-CN/views/settings.json` 中的 `configForm.flowCounting.labelsHelp`，说明开关选择和“全部关闭时统计所有跟踪目标”，复用 `configForm.objectLabels.summary`、`.empty` 与 `configForm.searchPlaceholder`；验证 `cd web && npm run i18n:extract:ci` 和 `npm run lint` 通过。
- [x] 3.2 更新 `docs/docs/configuration/flow_counting.md` 第 5 步，将逗号分隔输入改为开关列表，并说明候选来源和空选择语义；验证文档中不再出现要求手动输入逗号分隔标签的描述。

## 4. 集成验证

- [x] 4.1 运行 `cd web && npm run lint && npm run e2e:build`，确认类型检查、ESLint、E2E 规范检查和构建全部通过。
- [x] 4.2 运行流量统计与目标追踪相关 E2E，确认共享组件重构没有回归：`cd web && npx playwright test --config e2e/playwright.config.ts e2e/specs/settings/flow-counting.spec.ts e2e/specs/settings/object-filters.spec.ts --project=desktop`。
- [x] 4.3 复查 `git diff`，确认改动仅包含共享开关组件、标签候选、流量统计字段、对应测试、翻译和文档，不包含工作区既有的 debug-drawing 编辑器改动。

## Workflow follow-up

- 实现完成并通过项目评审后，按 OpenSpec 流程归档该变更。
