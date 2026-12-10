# 构建溯源审查台

登记构建产物溯源，核对编译版本中的依赖列表与签名摘要。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 构建产物 | `artifact` | 构建产物 | 产物路径、编译版本、签名摘要 |
| 依赖清单 | `dep` | 依赖清单 | 包名、安装版本、许可类型 |
| 锁定文件 | `lock` | 锁定文件 | 文件路径、锁定算法、锁定版本 |
| 许可证审计 | `license` | 许可证审计 | 许可名称、使用范围、合规判定 |
| 漏洞记录 | `vuln` | 漏洞记录 | 漏洞编号、受影响包、严重等级 |
| 补丁管理 | `patch` | 补丁管理 | 补丁编号、目标版本、应用时刻 |
| 构建配置 | `config` | 构建配置 | 配置键、配置值、生效环境 |
| 流水线记录 | `pipeline` | 流水线记录 | 运行编号、触发人、执行时长 |
| 签名验证 | `sign` | 签名验证 | 签名对象、签名算法、验证结果 |
| 环境变量 | `env_var` | 环境变量 | 变量键、脱敏值、注入方式 |
| 镜像层 | `docker` | 镜像层 | 层摘要、创建指令、层体积 |
| 构建缓存 | `cache2` | 构建缓存 | 缓存键、命中次数、失效规则 |
| 回滚记录 | `rollback` | 回滚记录 | 回滚版本、原版本号、回滚原因 |
| 构建标签 | `tag` | 构建标签 | 标签名称、绑定提交、创建时刻 |
| 构建监控 | `monitor` | 构建监控 | 监控项、阈值、当前值 |
| 审计日志 | `audit` | 审计日志 | 操作人、操作名称、操作时刻 |
| 密钥扫描 | `secrets` | 密钥扫描 | 扫描对象、命中规则、处理方式 |
| 部署验证 | `deploy` | 部署验证 | 部署环境、验证脚本、通过标记 |

## 构建证据对比与部署依据核对

镜像层(`docker`)与构建缓存(`cache2`)各有自己的清单。为支撑部署人员核对「同一镜像层、两轮构建批次」的层证据与缓存复用，新增了按需加载的证据对比页与部署核对面板：

- 入口：镜像层列表页(`/docker`)页头的「两次构建证据对比」按钮，以及每行的「证据对比」链接；侧边栏「构建证据对比」同样可达。路由为 `/docker/compare/:layerId?`，页面组件通过动态 `import()` 拆成独立 chunk，浏览概览/工作台时不会请求比较页资源。
- 对比页展示同一层（示例锚点 `DOCK-0003`，`RUN npm ci --production`，版本 `3.2.0`）的两轮实际构建批次 `BUILD-20251202-01` / `BUILD-20251203-02`：第一轮层证据与 `npm-cache`(156 命中)、`docker-layer-cache`(89 命中) 完整可查；第二轮缓存查询初次返回为空（保留空查询事件与缺项 `GAP-B2-CACHE-EMPTY`）。
- 可在页内选定比较结果（「以第一轮完整结果为准」「第二轮为空暂缓确认」「采用缓存补件，两轮证据闭合」），选择持久化在 `build-trace-desk:evidence-workspace:v1`，并可直接用选定结果推进 `DOCK-0003` 的「确认镜像」动作。
- 「缓存补件到达：登记补件」会登记补件 `CACHE-SUPP-20251203-01` 的编号、到达时间、来历通道/批次/接收人，以及「缓存未命中 + 新构建已完成、层摘要一致」的证明，并把补件证据追加到第二轮批次（初次空查询事实不被改写）。
- 部署验证(`/deploy`)页顶部的「镜像版本依据核对」面板读取已选定的比较结果，选择部署记录（默认 `DEPL-0003`）与被选镜像层后核对版本一致性，生成原部署复核：台账列出这笔复核实际采用的依据快照，缺项与后来材料来历逐笔留痕；未达可交验条件（版本不一致或存在阻塞缺项）时「完成原部署复核并确认」会被拦截，且不会调用通用确认动作。
- 需要采用补件时，「发起新核验（采用缓存补件）」会新建一笔部署验证记录（如 `DEPL-0005`）与独立复核：新台账包含补件且不重复，缺项只按当前证据闭合情况计算，**不继承原核验的旧缺项**；原核验始终保留缺项与补件来历，两笔记录绑定不同部署行，确认后分别经统一的 `local-service` 状态流转落盘。

相关代码：`src/domain/build-compare.ts`（场景/类型/纯计算）、`src/api/evidence-service.ts`（工作区持久化与流转）、`src/views/BuildCompareView.vue`（懒加载对比页）、`src/views/DeployEvidencePanel.vue`（部署核对面板，异步加载）。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `build-trace-desk:entries` 这一项，或调用 `resetModule(模块)`。
