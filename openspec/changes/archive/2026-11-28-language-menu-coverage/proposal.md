## Why

语言菜单键仍由 `GeneralSettings.tsx` 内的一份硬编码映射维护，没有使用 `languageUtil.ts` 的共享映射；一致性脚本只检查 `en` 和 `zh-CN`，而项目支持 34 种语言、存在 60 个 locale 目录，多个受支持语言的 `menu.language` 与语言标签并不完整，界面会静默回退到英文。

## What Changes

- 语言菜单统一使用 `getLanguageMenuKey`，删除组件内的重复映射。
- 一致性脚本覆盖全部受支持语言的 `menu.language` 标签，并报告 `review.preferredLanguage` 的英文回退情况。
- 补齐缺失的语言菜单标签；设置页标签允许英文回退，但必须被检查显式报告。
- 增加回归检查，防止再次在组件内复制语言键映射。

## Capabilities

### New Capabilities

- `language-settings`: 应用级语言菜单的键映射、标签覆盖与一致性校验。

### Modified Capabilities

（无）

## Impact

- `web/src/components/menu/GeneralSettings.tsx`
- `web/src/utils/languageUtil.ts`
- `web/scripts/check-language-labels.mjs`
- `web/public/locales/*/common.json`
- `web/public/locales/*/views/settings.json`
- `web/package.json`
- 不改变 `supportedLanguageKeys` 的语言集合或 `preferred_language` 的存储格式
