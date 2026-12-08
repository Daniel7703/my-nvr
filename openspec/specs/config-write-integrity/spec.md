# config-write-integrity Specification

## Purpose

定义批量配置写入在删除重置标记、整批原子性和失败定位方面的行为，避免缺失键导致整批更新失败，并让调用方知道具体失败的配置路径。

## Requirements

### Requirement: 删除缺失键保持幂等

批量配置更新中的空字符串值表示删除对应配置项。当目标键或数组下标不存在时，系统 MUST 把该删除视为无操作并继续处理其余更新；MUST NOT 抛出异常或中止整批写入。跳过删除 MUST NOT 在配置中创建空的父级映射或数组。

#### Scenario: 删除不存在的键

- **WHEN** 更新包含删除一个不存在的配置键，同时包含另一个有效更新
- **THEN** 系统 SHALL 应用另一个有效更新
- **AND** 缺失键的删除 MUST NOT 导致错误
- **AND** 配置文件 MUST 保持可解析

#### Scenario: 删除不存在的数组下标

- **WHEN** 更新包含删除一个超出数组长度的下标
- **THEN** 系统 MUST 跳过该删除
- **AND** 数组中的其他元素 MUST 保持不变

#### Scenario: 父级映射不存在

- **WHEN** 删除路径的中间父级键不存在
- **THEN** 系统 MUST 跳过该删除
- **AND** 配置中 MUST NOT 新增空的父级映射

### Requirement: 批量更新保持原子性

批量配置写入 SHALL 先应用全部更新，再一次性写盘。任一更新无法应用时，系统 MUST NOT 写入部分结果，原配置文件 MUST 保持不变。

#### Scenario: 单个更新失败

- **WHEN** 批量更新中的某个路径无法应用
- **THEN** 系统 MUST NOT 写入任何更新
- **AND** 原配置文件 MUST 保持不变

#### Scenario: 全部更新成功

- **WHEN** 批量更新中的所有路径都可应用
- **THEN** 系统 SHALL 一次性写入全部更新
- **AND** 写入结果 MUST 包含请求中的全部有效更新

### Requirement: 错误响应包含配置路径

当某个配置路径无法应用时，配置写入接口 SHALL 返回包含该路径和失败原因的可读错误，并使用 4xx 状态码。系统 MUST NOT 返回不包含路径的通用错误来替代可定位的路径错误。错误信息 MUST NOT 包含配置值或凭据。

#### Scenario: 路径应用失败

- **WHEN** 配置写入接口收到一个无法应用的配置路径
- **THEN** 响应状态码 MUST 为 4xx
- **AND** 响应消息 MUST 包含失败的配置路径
- **AND** 响应消息 MUST 包含可读的失败原因

#### Scenario: 空更新请求

- **WHEN** 请求展开后没有任何配置更新
- **THEN** 接口 MUST 返回 400
- **AND** 响应消息 MUST 说明没有配置数据
- **AND** 配置文件 MUST NOT 被修改
