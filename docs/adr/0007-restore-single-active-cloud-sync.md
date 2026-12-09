# 恢复 S3/R2 与 Dropbox 单活云同步

`SPEC.md` 早期将云同步列入「明确不做」，但作者在两台 Apple Silicon Mac（`mbp` / `mini`）间日常写论文时，项目里常包含大量实验原数据与高分辨率图表等大体积资产，不适合放进 Git 仓库。Git 继续专职源码版本管理（`SPEC.md` §3.4），云同步负责跨机增量传输项目库文件与原数据，且不制造第二个审阅或源码真相来源——本地源码始终是唯一真相来源。

具体决策如下：

1. **恢复范围与明确剔除**：从上游基线 `b062026` 恢复项目多机增量同步（`crates/simpleafy-s3` 与裁剪后的 `src-tauri/src/cloud`，包含单文件最高 16 GiB 的分块传输、内容哈希去重、编译产物 / `.simpleafy/` / 敏感凭据排除、非破坏性冲突副本保护与大规模删除挂起保护）以及应用 `settings.json` 跨机同步（冲突时由作者显式选择采用远端、保留本地或稍后决定）。**不恢复**定时打包备份集（`backup.rs` / `backup_commands.rs`）与已删除的 Notes 同步，也继续不做多人实时协作、自托管服务器与自有账号体系。
2. **双后端选项、单活（`≤ 1`）约束**：仅提供 **S3 兼容对象存储（S3 / Cloudflare R2 / MinIO）** 与 **Dropbox（公开 PKCE 授权码流程）** 两个后端，**同一时间生效的后端数量最多为 1（单活）**，切换后端前必须先显式断开当前后端；密钥与刷新令牌统一存入 `simpleafy-secrets` 系统钥匙串，不明文落盘或暴露给前端。明确放弃 **Google Drive**（`drive.rs`）。
3. **同步目录边界**：仅同步项目库内项目（`~/.simpleafy/projects`）。通过 `Open Folder` 打开的外部本地目录（Linked 目录）不参与同步，状态里如实统计跳过数量，需要跨机同步时由作者主动拷入项目库。
4. **低频调度与 CLI agent 协同**：自动同步防抖与最小轮次间隔从上游的保存后 3 秒 / 10 秒放宽至 **1 分钟（60 秒）**，保留手动立即同步与弱网 / 断网 / 限流下的指数退避重试，且绝不阻塞编辑、本地保存与编译。当项目正处于 **CLI agent** 运行**一轮**或轮后**冻结区**对账期间，自动挂起该项目的云端上传，待事后对账（ADR-0004）撤回越界改动并结算完毕后再恢复同步。
   - **本地 I/O 互斥与代次失效**：云同步仅在快速本地磁盘读写期间通过 `SyncLease::try_enter_io` 持有 `IoGuard`（计入 `in_flight_io`），绝不跨网络请求持锁；CLI agent 启动**一轮**时（`cloud::gate::enter_agent_turn`）先原子递增活跃轮次计数与同步代次（`epoch`），再等待 `in_flight_io` 排空归零，随后才拍这一轮开始前的基线快照（`review::begin_turn`）并放行 agent 运行。若轮后**冻结区**对账失败、超时或中断未结清，项目保持隔离挂起，直至下一轮对账干净完成或作者显式恢复同步。
   - **已知一致性窗口（发包前检查与真正发出请求之间）**：Dropbox 后端（`src-tauri/src/cloud/store.rs` `DropboxStore::send`）与 S3 后端（`src-tauri/src/cloud/s3.rs` `S3Store::send`，跨请求头组装与 SigV4 签名）在每次尝试发包前都会调用 `gate::check_active()` 校验租约，但 `check_active()` 检查通过与 `request.send().await` 真正发出 HTTP 请求之间不持有 `IoGuard`、没有线性化保护，CLI agent 的**一轮**可能恰好落在这个窗口内启动。该窗口后果严格受限：① 请求体携带的本地文件字节此前已在 `IoGuard` 内完成读盘，而这一轮开始前的基线快照是在 `in_flight_io` 排空之后才拍、agent 也在此之后才落盘，因此该次请求只可能携带这一轮开始前的内容；② 这一轮启动时推进的 `epoch` 已令当轮 `SyncLease` 失效，后续任何重试（网络错误、限流退避、令牌刷新）、分片提交、`version.json` 清单发布、远端删除以及同步时间戳更新仍会被 `StoreError::Suspended` 拦截。结论：这是避免跨网络延迟阻塞本地与 CLI agent 启动而保留的已知一致性窗口，不构成 agent 改动被上传或数据丢失。
5. **设置入口与透明呈现**：设置入口收归到 `Settings → Integrations → Cloud Sync`（不再塞入 `Data Storage`，`Data Storage` 保持纯本机磁盘占用）；在首页稿件清单、项目顶栏（`TopToolbar`）与命令面板三处克制地呈现同步、弱网待传与冲突状态，未连接时保持零视觉噪音。

## Considered Options

- **用 Git 私有仓（含 Git LFS）替代云同步**：适合 `.tex` / `.bib` 源码的版本追溯，但不适合承载动辄数 GiB 的实验原数据与素材（仓库膨胀、LFS 配额与维护成本高、跨机需反复手工提交推送，还会把未定稿的中间工作态塞进提交历史）。Git 与云同步各司其职更干净。
- **保留 Google Drive 后端**：上游 `drive.rs` 依赖编译期注入私有 `SIMPLEAFY_GOOGLE_CLIENT_ID` / `SIMPLEAFY_GOOGLE_CLIENT_SECRET`（且桌面客户端无法真正保密密钥），对个人硬 fork 的本地构建维护成本过高；S3 兼容存储与 Dropbox 公开 PKCE 已分别覆盖对象存储与消费级网盘场景，故直接放弃。
- **一并恢复定时打包备份集（`backup.rs`）**：长期版本控制已定为编译成功后的**检查点**加上作者自己的 git（`SPEC.md` §3.4），定时全量打包备份集既与这两层叠床架屋，又额外增加后台打包开销与远端冗余存储，故不恢复。
- **允许多个云后端双活并行**：同一份项目库同时向 S3 与 Dropbox 同步会引入两个远端状态源、成倍放大冲突与排障复杂度，对单人多机场景没有收益；强制单活（`≤ 1`，断开后方可切换）能把状态机、凭据生命周期与界面表达收敛到最简。

## Consequences

- 本 ADR 覆盖 `SPEC.md` 早期「不做云同步」的决定；`SPEC.md` §2 与 §4 已同步修订，继续明确排除多人实时协作、自托管服务器、自有账号体系、Google Drive、Notes 同步与定时打包备份集。
- `crates/simpleafy-s3` 与 `src-tauri/src/cloud` 按裁剪边界迁回，不再包含 `drive.rs`、`backup.rs`、`backup_commands.rs` 及 Notes 同步分支。
- 与 ADR-0004 形成明确协同：CLI agent 活跃**一轮**及轮后**冻结区**对账未结清期间挂起对应项目的云端同步，避免事后对账窗口期里短暂落盘的越界改动被推上云端。`DropboxStore::send` 与 `S3Store::send` 中 `check_active()` 通过到 `request.send().await` 真正发包之间保留了不持 `IoGuard` 的已知一致性窗口；因读盘先于 `in_flight_io` 排空与轮前快照，且 `epoch` 失效会拦截后续重试、`version.json` 发布与远端删除，该窗口最多发出携带轮前内容的单次请求，不构成 agent 改动泄露或数据丢失。
- 60 秒低频自动同步配合本地待同步队列与指数退避，降低频繁上传和弱网打扰；需要立即跨机切换时通过手动同步绕过等待。
- 仅项目库内项目自动同步，外部 `Open Folder` 目录不会悄悄上传；并发修改通过非破坏性冲突副本保护，长期版本仍只依赖**检查点**与作者自己的 git。
- 后续若调整后端范围或再次放弃云同步，需新增 ADR 覆盖本文。
