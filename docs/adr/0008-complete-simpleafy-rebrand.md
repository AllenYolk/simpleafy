# 完成全仓 Simpleafy 改名与上游名称隔离边界

状态：**已采纳（Accepted，取代 [ADR-0001](0001-superseded-initial-naming-policy.md)）**

M1–M3 核心功能与单活云同步全部合入 `main` 后，仓库需要彻底消除遗留的上游旧应用名、旧包名与上游私有镜像/CDN 域名，使代码与文档完全对应 Simpleafy 自身的产品形态与许可边界。

## Decision

1. **内部包名、二进制与标识符全量切换为 `simpleafy`**：
   - Rust 工作区全部 crate 统一命名为 `simpleafy-*`（桌面端主包为 `simpleafy-desktop`，库名为 `simpleafy_lib`，应用内附带 CLI 助手为 `simpleafy-cli`，独立 CLI 命令为 `simpleafy`）。
   - 前端 pnpm workspace 包统一命名为 `@simpleafy/*`，前端错误前缀、自定义事件、`localStorage` 键名统一使用 `simpleafy` 前缀。
   - 环境变量统一使用 `SIMPLEAFY_*`（如 `SIMPLEAFY_DATA_DIR`、`SIMPLEAFY_CLI`、`SIMPLEAFY_DOWNLOAD_MIRROR`）。
   - 项目内编译与检查点元数据路径统一使用 `.simpleafy/`、`_simpleafy_entry.tex`、`.simpleafy-latexmkrc`、`.simpleafy-checkpoints`（加密归档魔数同步更新为 `SIMPLEAFYCPARCHV`），内置技能统一命名为 `simpleafy-*`。
2. **移除所有旧镜像与旧 CDN 默认域名，直连官方上游源**：
   - 默认下载源全部改为真实官方上游地址（Tectonic 宏包源使用官方 `data1.fullyjustified.net` 与 `relay.fullyjustified.net`，TinyTeX、TexLab 与 Tectonic sidecar 使用官方 GitHub Releases，Biber 使用官方 SourceForge，字体包使用固定提交 SHA 的 `google/fonts` 与 `cdn.jsdelivr.net`，词典使用 `cdn.jsdelivr.net`，会议截稿日使用官方 `ccfddl`）；不引入任何未注册的伪造镜像域名，同时保留 `SIMPLEAFY_DOWNLOAD_MIRROR` 等可选自定义 HTTPS 镜像能力。
   - 技能目录、AI 模型目录与模型元数据默认直接使用编译进二进制的本地资源，仅在显式配置 `SIMPLEAFY_*_URL` 环境变量时才发起远程拉取。
3. **上游旧名称的严格隔离边界**：
   - 整个仓库（含前后端源码、脚本、配置、测试与全部文档）一律不得出现上游旧应用名称，**唯一例外**是明确的**致谢（Acknowledgements）**与**硬 fork 来源声明**（位于 `NOTICE`、`CITATION.cff`、`README.md` 致谢节、`CHANGELOG.md` 基线说明、`AGENTS.md` / `SPEC.md` / `docs/development.md` 底座声明，以及应用内 `About` / `Help & About` 的 Upstream Acknowledgment 卡片）。

## Consequences

- [ADR-0001](0001-superseded-initial-naming-policy.md) 正式作废。
- 后续任何新增代码、测试、脚本与文档均须遵守上述命名与边界，不再引入旧名称或上游私有域名。
- 用户本机已有的 `~/.simpleafy` 数据目录与 `io.github.allenyolk.simpleafy` 系统钥匙串服务名保持不变，现有本地项目库与云同步凭据无缝延续。
