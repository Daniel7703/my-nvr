# Tasks: language-menu-coverage

## 1. 语言切换器使用共享映射

- [x] 1.1 `GeneralSettings.tsx` 导入并使用 `getLanguageMenuKey`，删除本地 `specialKeyMap`
- [x] 1.2 确认特殊语言代码仍解析为 `zhCN`、`zhHant`、`ptBR`、`nb`、`yue`、`srLatn`
- [x] 1.3 确认新增语言只需更新 `preferredLanguages.json`，切换器无需再改组件

## 2. 一致性检查扩展

- [x] 2.1 `check-language-labels.mjs` 遍历全部 34 个受支持语言，检查各自 `common.json` 的 `menu.language.<menuKey>`
- [x] 2.2 保留 `en` 与 `zh-CN` 的 `review.preferredLanguage` 完整检查
- [x] 2.3 对其他语言缺失的 `review.preferredLanguage` 标签输出英文回退报告，不误报为菜单缺键
- [x] 2.4 增加源码检查：`GeneralSettings.tsx` 必须导入 `getLanguageMenuKey`，且不得出现 `specialKeyMap`
- [x] 2.5 检查失败时输出语言代码、缺失键和文件路径，并以非零状态退出

## 3. 补齐菜单标签

- [x] 3.1 运行检查生成缺失清单，按语言分组记录缺少的 `menu.language` 键
- [x] 3.2 为所有受支持语言补齐 `srLatn`，并为 `pt`、`yue-Hant`、`vi`、`th`、`hu` 等补齐 `be`、`bs`、`zhHant` 等缺失键
- [x] 3.3 优先使用已有本土化名称；暂缺可靠译文时写入英文名称，并在任务记录中标注需要母语复核的条目
- [x] 3.4 再次运行检查，确认 34 个语言的菜单键全部通过，回退报告只包含允许的设置页标签

## 4. 测试、文档与验证

- [x] 4.1 增加语言切换器回归覆盖，至少验证一个此前缺键的语言能显示完整菜单标签
- [x] 4.2 运行 `npm run i18n:check-languages`，确认无菜单缺键
- [x] 4.3 运行 `npx tsc --noEmit`、`npm run lint`、`npm run i18n:extract:ci`
- [x] 4.4 运行 `openspec validate language-menu-coverage --strict`
- [x] 4.5 更新相关文档，说明菜单标签覆盖范围与设置页英文回退策略
