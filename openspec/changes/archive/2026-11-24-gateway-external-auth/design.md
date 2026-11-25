# Design

## Context

当前网关是单进程 Node HTTP 服务，监听 `5000`，在鉴权子请求里把 `x-server-port` 硬编码为自身端口。后端把 `networking.listen.internal`（默认 `5000`）视为可信内部端口，命中后直接返回 `anonymous`/`admin`，不看会话。`networking.listen.external` 默认 `8971`，是设计上要求登录的对外端口。

约束：

- 不引入新依赖，网关保持零依赖 Node 脚本
- 产品代码不动，只改接入层
- 后端需要一个 WebSocket 端口（`5002`）与 go2rtc（`1984`）转发，两者也受同一套鉴权语义约束
- 浏览器 cookie 由后端签发，`cookie_secure` 为 false，HTTP 下可用

## Goals / Non-Goals

**Goals:**

- 浏览器流量能走真实 JWT 校验分支，登录、角色、摄像头级权限可被实际观察
- 内部端口继续为导出、运动搜索、流媒体内部拉流提供免鉴权通道
- 两种模式可一键切换，便于排障

**Non-Goals:**

- 不实现 TLS、不改动后端鉴权逻辑
- 不实现多用户管理界面之外的权限模型
- 不追求与 nginx 的字节级行为一致（例如缓存头细节）

## Decisions

### D1：单进程监听两个端口，而不是跑两个网关实例

两个 `http.Server` 共享同一套路由函数，仅在创建鉴权子请求时带上不同的端口声明。相比复制进程，避免端口分配与日志分散；相比环境变量控制单端口，可以在同一时刻同时满足浏览器与内部调用。

### D2：`x-server-port` 取自实际监听端口

把常量 `PORT` 换成每个 server 实例的端口。这样"声明自己是内部端口"这件事无法被误配置成全局默认值，也不再依赖手写常量与真实端口保持一致。

替代方案是显式配置 `GATEWAY_INTERNAL_PORT`/`GATEWAY_EXTERNAL_PORT`，仍然采用，但作为监听端口的来源，而不是声明值。

### D3：免鉴权白名单用精确路径匹配

白名单为 `/login`、`/logout`、`/auth/first_time_login`（转发时剥掉 `/api` 前缀后的形态）。使用精确路径匹配而非前缀，避免将来出现 `/login/xxx` 之类路径被意外放行。

匹配不限定 HTTP 方法：后端的登出端点实际是 `GET /logout`，首次登录重置是 `GET`，登录是 `POST`。若按方法固定下来，浏览器直接访问 `/api/logout` 会先被鉴权子请求拦成 401，反而清不掉一个已失效的会话 cookie。

### D4：模式切换放在浏览器入口一侧

`GATEWAY_AUTH_MODE=external|internal` 决定前端 dev 代理指向哪个端口，而不是决定服务端行为。服务端两个端口始终同时可用，因此切换不需要重启后端，也不会出现"关了鉴权但内部调用也失效"的状态。

### D5：鉴权成功判定为 2xx，并原样注入身份头

后端成功时返回 202 而非 200，判定必须是区间而非等值。注入 `remote-user`/`remote-role` 与 `remote-groups`（如存在），并在失败时透传状态码、`Location` 与 `Set-Cookie`。

## Risks / Trade-offs

- [每个请求多一次内部 HTTP 往返] → 与 nginx `auth_request` 同构，局域网内开销可忽略；必要时后续加短 TTL 缓存，但会牺牲"改密码立即失效"的语义，本期不做
- [WebSocket 升级请求也要鉴权] → 升级请求同样走子请求，并在转发时注入 `x-forwarded-host`，避免后端跨域校验拒绝
- [cookie 在 5000 与 8971 之间共享] → 两端口同 host 不同端口，cookie 默认按 host 生效，切换模式后无需重新登录；若出现串号，用不同 `GATEWAY_*_PORT` 隔离验证
- [误把对外端口当内部端口] → 端口声明来自实际监听端口，配置写错会直接表现为"需要登录"，属于安全方向的失败

## Migration Plan

1. 保留 `5000` 现状，新增 `8971`，默认浏览器入口仍指向 `5000`，确认无回归
2. 切 `GATEWAY_AUTH_MODE=external`，验证登录流程与权限
3. 回滚方式：改回 `internal` 即可，无需改动后端
