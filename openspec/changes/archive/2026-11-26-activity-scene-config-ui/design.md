## Context

review 的 GenAI 配置分区由后端 `GenAIReviewConfig` 生成的 JSON schema 驱动，前端 `review.ts` 只做局部 uiSchema 覆盖。当前状态：

- 字段顺序完全由 schema 的 `properties` 顺序决定，`review.ts` 的 `fieldOrder` 仅把 `genai.enabled` 提到最前（展开为 `ui:order: ["enabled", "*"]`）。
- `activity_context_templates` 是 `dict[str, str]`，由 rjsf 的 `additionalProperties` 机制渲染；每个条目走 `WrapIfAdditionalTemplate`，固定为「键 / 值」左右两栏，标签取 `views/settings` 里的通用键 `configForm.additionalProperties.keyLabel/valueLabel`，值用默认单行 `BaseInputTemplate`。
- 「活动场景」下方的只读预览 `ActivityContextPreview` 已经是一个 `rounded-lg bg-secondary p-4` 卡片，正文放在 `bg-background` 的等宽区块里。
- 字段标签来自 Pydantic `title`，由 `generate_config_translations.py` 生成到 `web/public/locales/en/config/*.json`；`zh-CN` 由人工维护。

约束：配置键、取值、校验、提示词注入、API 载荷都不能变；不要影响 logger、environment_vars、genai provider 等其他使用 `additionalProperties` 的分区。

## Goals / Non-Goals

**Goals:**

- 界面文案改为「活动场景」「自定义活动场景」「场景名」「上下文提示词」，保留「活动上下文提示」字段名。
- 「额外关注事项」排在「活动上下文提示」之后。
- 自定义活动场景按竖排卡片呈现，提示词文本框整宽、8 行，外观与提示词预览卡片一致。

**Non-Goals:**

- 不改 `activity_context*` 配置键、枚举值、校验规则、模板正文与提示词注入逻辑。
- 不改 `GET /api/genai/activity_contexts` 的返回结构。
- 不重做活动上下文下拉与只读预览的现有交互。
- 不为自定义场景增加排序、重命名时的引用联动等新能力。

## Decisions

### 1. 用模型字段顺序实现「额外关注事项」后移

把 `GenAIReviewConfig.additional_concerns` 的定义移动到 `activity_context_prompt` 之后，字段顺序变为 enabled → activity_context → activity_context_templates → activity_context_prompt → additional_concerns → 其余字段。

- 理由：schema 顺序就是界面顺序，一处改动同时覆盖全局与相机两个层级；新增字段将来会自然追加在末尾，不会被 `ui:order` 的通配符提前。
- 替代方案：在 `review.ts` 的 `fieldOrder` 里列出 13 个 `genai.*` 路径。`ui:order` 未列出的字段会被 `"*"` 按 schema 顺序补在后面，所以只想把 `additional_concerns` 放到末尾也必须把其余字段全部列出，维护成本高且易漂移。
- 影响：`model_json_schema()` 属性顺序与生成的英文翻译顺序随之变化，但对配置解析、API 返回值和已保存的 YAML 无影响。

### 2. 在 `WrapIfAdditionalTemplate` 增加通用的值标签与竖排布局选项

新增两个 ui 选项：

- `additionalPropertyValueLabel`：与现有 `additionalPropertyKeyLabel` 对称，按 `views/settings` 命名空间解析 key，缺省仍用 `configForm.additionalProperties.valueLabel`。
- `additionalPropertyLayout: "stacked"`：把条目渲染为独立卡片，场景名在上、值在下，各占整行；卡片用 `rounded-lg bg-secondary p-4 space-y-3`，删除按钮放在卡片右上角。默认值保持现有左右两栏行为。

- 理由：改动集中在一个模板文件，其他字典字段（logger、environment_vars、genai provider）零影响；`ui:options` 是这套表单既有的扩展方式。
- 替代方案：为 `activity_context_templates` 写专用 rjsf field 组件。需要重新实现 additionalProperties 的增删、key 重命名与校验，容易与 rjsf 行为漂移，收益只有样式控制。

### 3. 用 textarea 与 rows 实现 8 行提示词输入

在 `review.ts` 的 `activity_context_templates.additionalProperties` 设置 `ui:widget: "textarea"`、`ui:options: { rows: 8, size: "full" }`。`TextareaWidget` 已支持 `options.rows`（默认 3）与 `size`（`full` 映射 `max-w-full`）。

- 理由：零新增组件；`ConfigForm` 的 `*` 覆盖已经会把 uiSchema 写到 `additionalProperties`，与该结构一致。
- 备选：新写一个带固定高度的输入组件，没有必要。

### 4. 文案落点

- 字段级 label/description：改 Pydantic `title`/`description` 后重跑 `python3 generate_config_translations.py` 生成英文；`web/public/locales/zh-CN/config/{global,cameras}.json` 人工改中文。
- 自定义条目的两个输入标签放在 `web/public/locales/{en,zh-CN}/views/settings.json` 的 `configForm.additionalProperties` 段（`WrapIfAdditionalTemplate` 固定用该命名空间解析），通过 ui 选项引用，避免复用通用「键 / 值」。
- 中文用词：活动场景 / 自定义活动场景 / 场景名 / 上下文提示词；英文用词：Activity scene / Custom activity scenes / Scene name / Context prompt。描述中把「活动上下文模板」改为「自定义活动场景」，且不枚举模板名。
- 文档 `review_summaries.md`、`config.md` 中出现的界面路径与字段名同步更新。

## Risks / Trade-offs

- [移动模型字段触发 schema 与英文翻译顺序变化，e2e mock 的 `config-schema.json` 可能过期] → 重跑 `generate_config_translations.py`；如 e2e 数据包含该 schema，按 `PYTHONPATH=. python3 web/e2e/fixtures/mock-data/generate-mock-data.py` 重新生成并确认 diff 只含顺序变化。
- [竖排布局改动影响其他字典字段] → 新选项默认关闭，只有 `review.ts` 显式开启；回归 logger 日志级别、environment_vars、genai provider 三个分区。
- [卡片化后 rjsf 的「添加」按钮仍由 `ObjectFieldTemplate` 渲染，视觉上可能与卡片分离] → 任务里包含浏览器实测，必要时给该分区加 `ui:options` 间距调整。
- [8 行文本框在小屏上偏高] → 用户明确要求 8 行，接受该取舍；`Textarea` 本身可滚动。
- [中文标签改错会与英文不一致] → 任务包含 `npm run i18n:extract:ci` 与中英文对照检查。

## Migration Plan

无数据迁移。部署即生效，已有 `config.yml` 与相机级配置无需改动。回滚只需还原代码与语言文件，配置键与取值前后一致。

## Open Questions

无。
