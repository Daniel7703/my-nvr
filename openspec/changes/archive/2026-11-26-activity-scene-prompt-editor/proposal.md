## Why

配置活动场景的提示词目前有两处重复内容：选中场景后下方会显示一份只读提示词预览，用户若要修改还得把内容复制到「活动上下文提示」文本框；自定义活动场景又排在分区中间，把「活动场景」「活动上下文提示」「额外关注事项」的阅读顺序打断。提示词文本需要用户自己从头组织，缺少快速润色的手段。

## What Changes

- 选中「活动场景」后，把该场景的提示词直接填入「活动上下文提示词」文本框；当文本框已有内容时先弹窗确认，确认后覆盖。原有只读的提示词预览卡片移除。
- 「活动上下文提示」重命名为「活动上下文提示词」，配置键 `activity_context_prompt` 保持不变。英文标签保持 `Activity context prompt`。
- 「自定义活动场景」移动到 GenAI 配置分区最底部，排在「额外关注事项」之后。
- 「活动上下文提示词」与每条自定义活动场景的提示词文本框右上角新增「润色」按钮：调用已配置的 chat 角色模型，按当前界面语言生成 markdown 格式的润色结果，先在框下方展示预览，用户确认后再写入文本框。
- 布局调整：提示词文本框整宽并直接位于字段标题下方，润色按钮与预览区跟随文本框排布。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `activity-context-profiles`：活动场景选择后的提示词填充、字段更名、自定义活动场景排序、提示词润色与文本框布局的界面行为发生变化。

## Impact

- 后端：新增提示词润色接口（基于 chat 角色），复用现有 GenAI 客户端；配置解析、校验、提示词注入逻辑不变。
- 前端：`web/src/components/config-form/section-configs/review.ts`、活动场景字段控件、提示词文本框控件、`WrapIfAdditionalTemplate`、`ActivityContextPreview`（移除）、对应语言文件与文档。
- 配置兼容：`activity_context`、`activity_context_templates`、`activity_context_prompt` 三个键与取值不变，无需迁移；已保存的提示词不会被后台改写，只在用户选中场景并确认时覆盖。
- 依赖：无新增 npm 或 Python 依赖，markdown 渲染复用 Chat 页面已有的 `react-markdown`。
