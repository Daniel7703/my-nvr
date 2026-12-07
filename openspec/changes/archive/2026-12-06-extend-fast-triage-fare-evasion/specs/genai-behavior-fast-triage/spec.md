# Spec Delta

## MODIFIED Requirements

### Requirement: 行为输出语义

快速研判结果 SHALL 包含 `possible_fall`、`possible_fight`、`possible_climb`、`possible_fare_evasion` 四类行为。每类行为 MUST 包含是否可能发生、0 到 1 的置信度和简短依据，并汇总 `needs_review`。所有展示和通知文案 MUST 表达“可能发生，需要人工复核”，MUST NOT 表述为已确认事件或已识别身份。

#### Scenario: 输出三类行为

- **WHEN** 模型返回合法 JSON
- **THEN** 结果 MUST 包含 `possible_fall`、`possible_fight`、`possible_climb` 三类行为的状态、置信度和依据
- **AND** 这三类行为的语义 MUST 与扩展前保持一致

#### Scenario: 输出逃票行为

- **WHEN** 模型返回合法 JSON
- **THEN** 结果 MUST 包含 `possible_fare_evasion` 的状态、置信度和依据
- **AND** 任一行为成立时 `needs_review` MUST 为真

#### Scenario: 没有可疑行为

- **WHEN** 四类行为都没有达到模型判定的成立条件
- **THEN** `needs_review` MUST 为假
- **AND** 系统 MUST NOT 生成需要复核的通知

#### Scenario: 非法或矛盾输出

- **WHEN** 模型输出缺少必需字段、置信度越界或行为字段不合法
- **THEN** 系统 MUST 把本次结果记录为失败
- **AND** MUST NOT 展示部分行为结果

## ADDED Requirements

### Requirement: 逃票行为覆盖

快速研判 SHALL 把 `possible_fare_evasion` 定义为未支付或未验证票卡而通过闸机、护栏或收费区域的行为，包括尾随他人过闸、贴身通过宽闸机或无障碍闸机、冒用他人票卡，以及未刷卡或未投币直接通过。该行为 MUST 与攀爬翻越区分；没有收费或票卡验证设施的场景 MUST NOT 标记该行为。

#### Scenario: 尾随他人过闸

- **WHEN** 画面显示一人完成刷卡或验证后通过闸机，另一人紧贴其身后在未单独验证的情况下通过
- **THEN** 模型 MUST 把 `possible_fare_evasion` 标记为可能发生
- **AND** `needs_review` MUST 为真

#### Scenario: 通过宽闸机或无障碍闸机

- **WHEN** 行人从宽闸机或无障碍闸机通过，且画面中没有付款、刷卡或票卡验证动作
- **THEN** 模型 MUST 把 `possible_fare_evasion` 标记为可能发生
- **AND** 依据 MUST 描述可见的未验证通过特征

#### Scenario: 没有收费设施

- **WHEN** 画面中没有闸机、收费区域或票卡验证设施
- **THEN** `possible_fare_evasion` MUST 为未检测
- **AND** 其置信度 MUST 不高于 0.5

#### Scenario: 攀爬收费闸机

- **WHEN** 一人攀爬翻越收费闸机，且可见证据表明其目的是逃避付费
- **THEN** `possible_climb` MUST 为可能发生
- **AND** `possible_fare_evasion` MUST 一并标记为可能发生

### Requirement: 历史三类结果兼容展示

前端 SHALL 兼容已存储的只包含三类行为的快速研判结果。缺少 `possible_fare_evasion` 字段时，界面 MUST 继续展示已有三类行为，并 MUST NOT 因字段缺失而报错或推断该行为已经发生。

#### Scenario: 展示旧的三类结果

- **WHEN** Review 中的快速研判结果只有 `possible_fall`、`possible_fight`、`possible_climb`
- **THEN** 详情 MUST 正常展示这三类行为及其依据
- **AND** 缺失的 `possible_fare_evasion` MUST 按未知或未检测处理
- **AND** 页面 MUST NOT 抛出错误

#### Scenario: 新结果包含四类行为

- **WHEN** 快速研判成功并保存新结果
- **THEN** 结果 MUST 同时包含四类行为字段
- **AND** 前端 MUST 展示全部四类行为
