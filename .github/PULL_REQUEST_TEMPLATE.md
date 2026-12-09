<!-- simpleafy · 单人 fork，PR 是「哪台机器做完了什么」的记录 -->

## Machine

Machine: `mbp` <!-- 必填：mbp 或 mini；与标签 machine:<id> 保持一致 -->

## Summary

<!-- 这个 PR 做了什么、为什么。只列关联 issue 编号，不要使用 Closes/Fixes 自动关票，见 docs/agents/workflow.md。 -->

Related: #

## Changes

-

## How was this tested?

<!-- 跑了哪些自动化检查命令、在哪台机器。流程不设实机/GUI 手动验收卡点，完成以改动进 main 与自动化检查、云端 CI 通过为准，见 docs/agents/workflow.md。 -->

- [ ] `pnpm lint` passes
- [ ] `pnpm i18n:types:check && pnpm i18n:validate` passes
- [ ] 受影响模块的定向 `vitest` / `pnpm build` passes
- [ ] 动了 Rust 侧：`cargo fmt` / `cargo clippy` / 定向 `nextest` passes

## Checklist

- [ ] 改动聚焦（没有顺手重构）
- [ ] 后端逻辑（路径、git、解析）有测试
- [ ] 用户可见改动更新了文档 / `SPEC.md` 相关条目
- [ ] 没有把上游 `simpleafy` 商标、域名、pubkey 带进新代码
