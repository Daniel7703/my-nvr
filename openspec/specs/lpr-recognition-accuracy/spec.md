# lpr-recognition-accuracy Specification

## Purpose

规定运行时车牌识别在文本归一化、格式校验、聚类代表选择、事件内锁定、车牌与车辆空间关联、贴边处理、运动掩码和诊断方面的行为，确保事件车牌来自当前车辆，完整车牌不会被截断变体取代。

## Requirements

### Requirement: 车牌文本归一化

系统 SHALL 在车牌文本进入校验、聚类、代表选择和事件发布之前执行统一归一化。

归一化 MUST 包括 Unicode NFKC 全角转半角、拉丁字母转大写、删除 `·`、`•`、`・`、`-`、`_`、空格、制表符和换行，并保留中日韩字符、拉丁字母和数字。

#### Scenario: 分隔符变体

- **WHEN** OCR 返回 `京K·S0537`、`京K S0537` 或 `京K-S0537`
- **THEN** 系统 MUST 将它们归一化为 `京KS0537`
- **AND** 这些观测 MUST 进入同一个候选集合

#### Scenario: 全角字符

- **WHEN** OCR 返回 `ｊｚ９４４５`
- **THEN** 系统 MUST 归一化为 `JZ9445`

#### Scenario: 原始文本保留

- **WHEN** 系统归一化车牌文本
- **THEN** 系统 MUST 保留原始 OCR 文本用于日志、调试裁剪和 `plate_variants`
- **AND** 原始文本 MUST NOT 覆盖事件展示的归一化车牌

#### Scenario: 空文本

- **WHEN** 归一化结果为空白
- **THEN** 系统 MUST 将该观测视为无效
- **AND** MUST NOT 使用空字符串参与聚类或事件发布

### Requirement: 相机级格式校验

系统 SHALL 支持全局和相机级的车牌格式正则，并在归一化之后使用 `re.fullmatch` 校验候选。

相机级 `format` MUST 覆盖全局 `format`。配置了格式时，只有通过校验的候选可以成为事件车牌代表。

#### Scenario: 格式校验通过

- **WHEN** 相机配置中国标准车牌正则，归一化结果为 `京L87802`
- **THEN** 系统 MUST 接受该候选进入代表选择

#### Scenario: 格式校验失败

- **WHEN** 相机配置中国标准车牌正则，候选为 `87802` 或 `JZ9445`
- **THEN** 系统 MUST 拒绝该候选
- **AND** MUST NOT 仅因为其置信度高而发布

#### Scenario: 无候选通过格式

- **WHEN** 相机配置了格式且事件中没有任何候选通过
- **THEN** 事件车牌 MUST 为空
- **AND** 系统 MUST 记录 `plate_rejected_reason=format`
- **AND** MUST NOT 退化为截断字符串

#### Scenario: 未配置格式

- **WHEN** 相机和全局都没有配置 `format`
- **THEN** 系统 MUST 保持现有兼容行为
- **AND** 仍然 MUST 执行完整度优先的代表选择

#### Scenario: 非法正则

- **WHEN** 配置的 `format` 不是合法正则
- **THEN** 系统 MUST 在配置校验阶段拒绝该配置
- **AND** MUST 返回包含相机名和字段名的错误信息

### Requirement: 完整度优先的聚类代表选择

系统 SHALL 使用归一化文本聚类，并按格式有效、已知车牌匹配、非截断、完整长度、支持次数、平均置信度、平均面积和首次出现时间选择事件车牌代表。

同一簇内，短字符串是更长候选的严格后缀、前缀或删除一个字符的变体时，短字符串 MUST NOT 仅因平均置信度更高而成为代表。

#### Scenario: 完整车牌击败截断车牌

- **WHEN** 一个事件包含 1 个 `87802` 和 5 个 `京L87802`
- **THEN** 代表 MUST 为 `京L87802`
- **AND** `87802` MUST NOT 因为置信度更高而胜出

#### Scenario: 缺失省份

- **WHEN** 一个事件包含 `JZ9445` 和 `京JZ9445`
- **THEN** 代表 MUST 为 `京JZ9445`

#### Scenario: 完整长度相同

- **WHEN** 同一车牌存在多个长度相同的候选
- **THEN** 系统 MUST 优先选择支持次数更多的候选
- **AND** 支持次数相同时 MUST 使用平均置信度、平均面积和首次出现时间做确定性排序

#### Scenario: 两个不同完整车牌

- **WHEN** 一个事件中出现两个都通过格式且长度相同的不同车牌
- **THEN** 系统 MUST NOT 将它们合并为同一个代表
- **AND** MUST 按支持次数和置信度选择当前代表
- **AND** 后续出现强冲突时 MUST 遵循事件内锁定规则

#### Scenario: 单候选

- **WHEN** 事件只有一个通过校验的候选
- **THEN** 系统 MUST 使用该候选作为代表

### Requirement: 事件内车牌锁定与冲突处理

系统 SHALL 在事件内锁定已确认的完整车牌，避免长事件中后续车辆静默覆盖事件车牌。

稳定完整车牌达到 2 次支持，或成为事件唯一完整候选时，系统 MUST 将其设为 `plate_canonical`。

锁定后，只有与 `plate_canonical` 归一化后相同或编辑距离小于等于 2 的观测可以参与代表选择。

#### Scenario: 锁定完整车牌

- **WHEN** `京M76967` 在一个事件中被观察到 2 次且通过格式校验
- **THEN** 系统 MUST 将其锁定为 `plate_canonical`

#### Scenario: 后续车辆冲突

- **WHEN** 已锁定 `京M76967` 后事件中连续出现 2 次 `京B06498`
- **THEN** 事件车牌 MUST 保持 `京M76967`
- **AND** 系统 MUST 设置 `plate_conflict=true`
- **AND** MUST 记录冲突车牌和次数

#### Scenario: 冲突标记不覆盖车牌

- **WHEN** 事件存在 `plate_conflict=true`
- **THEN** 事件结束写入数据库的车牌 MUST 保持已确认的 `plate_canonical`
- **AND** MUST NOT 使用最后几帧的冲突车牌替换

#### Scenario: 尚未锁定

- **WHEN** 事件还没有形成稳定完整车牌
- **THEN** 不同车牌可以继续竞争代表
- **AND** 一旦出现通过格式的完整车牌，系统 MUST 优先锁定它

### Requirement: 车牌与车辆空间关联

对于基于车辆裁剪的车牌识别，系统 SHALL 验证车牌框属于当前跟踪车辆。

车牌中心 MUST 位于车辆框下半部分和水平 15% 到 85% 范围内。车牌宽高与车辆宽高的比例 MUST 在合理范围内。车牌框至少 80% 面积 MUST 落在车辆框内。

多个候选通过校验时，系统 MUST 按到车辆底部中心锚点的距离选择，距离相同时再比较检测分数。

#### Scenario: 本车车牌

- **WHEN** 车牌位于车辆底部中心附近并满足尺寸比例
- **THEN** 系统 MUST 接受该车牌作为当前车辆的观测

#### Scenario: 背景车辆车牌

- **WHEN** 车牌位于车辆框上半部分或远离车辆底部中心
- **THEN** 系统 MUST 拒绝该车牌
- **AND** MUST 记录 `plate_rejected_reason=outside_vehicle`

#### Scenario: 多个车牌候选

- **WHEN** 车辆裁剪中检测到多个车牌，其中一个分数更高但离本车底部中心更远
- **THEN** 系统 MUST 选择距离更近的车牌
- **AND** MUST NOT 仅按检测分数选择

#### Scenario: 车辆底部被画面裁切

- **WHEN** 车辆框底部贴着画面底部
- **THEN** 系统 MUST 允许车牌中心位于车辆框底部以下最多 15% 车辆高度
- **AND** 仍然 MUST 拒绝明显属于其他车辆的车牌

#### Scenario: 本车车牌不可见

- **WHEN** 当前车辆没有车牌通过空间关联
- **THEN** 系统 MUST 返回未识别
- **AND** MUST NOT 挂上背景车辆的车牌

#### Scenario: 专用 LPR 相机

- **WHEN** 相机使用专用 LPR 全帧路径且没有车辆框
- **THEN** 系统 MUST 跳过本车锚点校验
- **AND** 仍然 MUST 执行格式、贴边和面积校验

### Requirement: 贴边车牌处理

系统 SHALL 拒绝字符被裁剪边缘切断的车牌观测，并在可能时使用原图上下文重新裁剪。

车牌检测框 MUST 先扩大 12%。扩大后触碰裁剪边缘或原始检测框距离边缘小于 2 像素时，系统 MUST 标记 `edge_clipped` 并使用更大的上下文重裁。

#### Scenario: 左侧被切断

- **WHEN** 车牌检测框左侧贴住车辆裁剪边缘
- **THEN** 系统 MUST 标记 `edge_clipped`
- **AND** MUST 使用原图车辆框左右各 20%、上下各 15% 的上下文重新检测

#### Scenario: 重裁后完整

- **WHEN** 上下文重裁后检测到完整车牌
- **THEN** 系统 MUST 接受重裁后的车牌观测
- **AND** MUST 使用重裁后的框计算面积和置信度

#### Scenario: 重裁后仍贴边

- **WHEN** 上下文重裁后车牌仍然贴边
- **THEN** 系统 MUST 拒绝该次观测
- **AND** MUST NOT 将缺字结果加入聚类

#### Scenario: 最终裁剪边距

- **WHEN** 车牌通过校验
- **THEN** 最终车牌裁剪 MUST 额外扩大 10% 到 15%
- **AND** MUST 保留车牌边框和少量车身上下文

### Requirement: 运动掩码边界

系统 SHALL 避免运动掩码破坏跟踪车辆内部的车牌像素。

对于车辆裁剪路径，运动掩码 MUST 只应用于车辆框外部。车辆框内部 MUST 保留原始 BGR 像素。

#### Scenario: 车辆框内车牌

- **WHEN** 车辆正在运动且车牌位于车辆框内
- **THEN** 车辆框内像素 MUST NOT 被置黑
- **AND** 车牌检测 MUST 使用原始像素

#### Scenario: 框内运动比例低

- **WHEN** 车辆框内运动像素比例低于阈值
- **THEN** 系统 MAY 跳过本次 LPR
- **AND** MUST 记录 `motion_ratio_in_box` 和跳过原因
- **AND** MUST NOT 通过置黑框内像素来跳过

#### Scenario: 专用 LPR 全帧路径

- **WHEN** 相机使用专用 LPR 全帧路径
- **THEN** 系统 MAY 使用现有全帧运动掩码
- **AND** 车牌 OCR MUST 使用未被掩码破坏的原始像素区域

### Requirement: 车牌识别诊断

系统 SHALL 记录足够的诊断信息，用于区分成像问题、空间关联问题、格式问题和聚合问题。

诊断信息 MUST 包括原始车牌、归一化车牌、车牌分数、车辆框、车牌框、锚点距离、拒绝原因、聚类候选、选中车牌和选择原因。

#### Scenario: 拒绝原因

- **WHEN** 一次车牌观测被拒绝
- **THEN** 日志 MUST 包含 `rejected_reason`
- **AND** 原因 MUST 属于 `format`、`edge_clipped`、`outside_vehicle`、`too_small`、`motion` 或 `no_detection`

#### Scenario: 聚类诊断

- **WHEN** 系统选择事件车牌代表
- **THEN** 日志 MUST 包含候选列表、支持次数、选中车牌和 `selection_reason`

#### Scenario: 调试裁剪

- **WHEN** `debug_save_plates` 开启
- **THEN** 系统 MUST 同时保存原始裁剪和增强后的 OCR 输入
- **AND** 文件名 MUST 分别带 `_raw` 和 `_ocr` 后缀

#### Scenario: 变体上限

- **WHEN** 调试模式保存 `plate_variants`
- **THEN** 系统 MUST 最多保存 8 个变体
- **AND** 生产模式 MUST NOT 写入大规模变体对象

### Requirement: 手动车牌裁剪校验

系统 SHALL 在手动车牌裁剪识别中复用运行时的车牌格式、最小长度和最小面积校验，并返回可诊断的拒绝原因。

#### Scenario: 合法手动车牌

- **WHEN** 手动裁剪中的车牌归一化后通过格式和最小长度校验，且面积不低于 `lpr.min_area`
- **THEN** 系统 MUST 返回该车牌文本和置信度
- **AND** 系统 MUST 保留原始 OCR 文本用于诊断

#### Scenario: 格式或长度拒绝

- **WHEN** 手动裁剪中的文本未通过相机或全局格式校验，或长度低于 `min_plate_length`
- **THEN** 系统 MUST 拒绝该结果
- **AND** 拒绝原因 MUST 为 `format` 或 `length`，与运行时诊断原因一致
- **AND** 系统 MUST 记录具体失败字段

#### Scenario: 最小面积拒绝

- **WHEN** 手动裁剪中通过文本校验的车牌面积低于 `lpr.min_area`
- **THEN** 系统 MUST 拒绝该结果
- **AND** 拒绝原因 MUST 为 `too_small`
- **AND** 系统 MUST NOT 因为 OCR 置信度高而接受

#### Scenario: 多个车牌候选

- **WHEN** 手动裁剪中检测到多个车牌，其中部分候选未通过校验
- **THEN** 系统 MUST 只从通过校验的候选中选择结果
- **AND** 所有候选都未通过时 MUST 返回未识别

#### Scenario: 无车牌

- **WHEN** 手动裁剪中没有检测到车牌，或所有候选都未达到 OCR 识别阈值
- **THEN** 系统 MUST 返回未识别
- **AND** 拒绝原因 MUST 为 `no_detection`

#### Scenario: 源图尺寸换算

- **WHEN** 请求提供源图宽度和高度
- **THEN** 系统 MUST 把裁剪图中的车牌面积按源图与相机 detect 分辨率的比例换算后再比较 `lpr.min_area`
- **AND** 比例计算 MUST 同时考虑水平与垂直缩放

#### Scenario: 缺少源图尺寸

- **WHEN** 请求没有提供源图宽度和高度
- **THEN** 系统 MUST 使用裁剪图像素面积作为近似参考并执行面积下限校验
- **AND** 系统 MUST 记录面积判定为近似值
- **AND** MUST NOT 因为缺少源图尺寸而跳过格式和长度校验

#### Scenario: 手动结果标记

- **WHEN** 识别结果来自自由手动画框而不是人物或车辆候选
- **THEN** 系统 MUST 把结果标记为未验证宿主
- **AND** 界面 MUST NOT 把该结果展示为已验证车辆归属
- **AND** 用户确认后仍 MUST 允许创建车牌追踪目标
