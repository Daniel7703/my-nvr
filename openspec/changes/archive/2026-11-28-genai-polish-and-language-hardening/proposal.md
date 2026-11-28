## Why

润色功能还有三个影响正确性和可用性的缺口：前端把 `i18n.language`（如 `zh-CN`）直接传给后端，后端据此要求模型“用 zh-CN 重写”，而不是用英文语言名；`/genai/roles` 请求失败或仍在加载时按钮只是不可用，没有说明原因；润色组件把 `views/settings` 命名空间写死，复用到设置页以外会失效。首选语言的英文名称还依赖运行时的 `Intl.DisplayNames`，不同浏览器/ICU 版本可能给出不同结果，且语言标签与语言切换器存在重复维护。

## What Changes

- 润色请求改为发送稳定的英文语言名（例如 `Simplified Chinese`），与 `preferred_language` 的存储约定一致，未知语言回退到原始代码。
- 区分 chat 角色加载中、不可用和请求失败三种状态：按钮保持禁用时提供可读提示，失败后可重试。
- 为润色组件增加可配置的 i18n 命名空间选项，默认仍为 `views/settings`，设置页以外可复用。
- 为首选语言建立静态英文名映射，不再依赖浏览器 ICU 生成保存值；`Intl.DisplayNames` 仅作为未知语言的兜底。
- 增加自动化一致性检查，验证语言列表、`views/settings` 标签、`menu.language` 键和英文名映射互相对齐，避免新增语言时漏配。
- 补充相关 Playwright 覆盖与文档说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `genai-config-ui`: 新增润色请求语言、模型状态反馈与复用命名空间的要求，并新增语言名称跨浏览器稳定性和标签一致性校验要求。

## Impact

- `web/src/components/config-form/theme/widgets/ActivityPromptTextareaWidget.tsx`
- `web/src/components/config-form/section-configs/objects.ts`
- `web/src/components/config-form/section-configs/review.ts`
- `web/src/utils/languageUtil.ts`
- `web/src/lib/const.ts` 或新的语言常量模块
- `web/public/locales/en/views/settings.json`
- `web/public/locales/zh-CN/views/settings.json`
- `web/e2e/specs/settings/object-caption-polish.spec.ts`
- 新增语言标签一致性检查脚本与 npm script
- 不涉及后端接口或配置字段变更
