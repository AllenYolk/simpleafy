<!-- simpleafy · 单人 fork，PR 是「哪台机器做完了什么」的记录 -->

## Machine

Machine: `mbp` <!-- 必填：mbp 或 mini；与标签 machine:<id> 保持一致 -->

## Summary

<!-- 这个 PR 做了什么、为什么。 -->

Closes #

## Changes

-

## How was this tested?

<!-- 跑了哪些命令、在哪台机器、有没有手动验证。两台 Mac 环境不同，写清楚。 -->

- [ ] `pnpm test` passes
- [ ] `pnpm lint` passes
- [ ] 动了 Rust 侧：`python3 scripts/run-nextest.py workspace` passes
- [ ] 需要交互验证：`pnpm tauri dev` 里手动走了一遍

## Checklist

- [ ] 改动聚焦（没有顺手重构）
- [ ] 后端逻辑（路径、git、解析）有测试
- [ ] 用户可见改动更新了文档 / `SPEC.md` 相关条目
- [ ] 没有把上游 `oleafly` 商标、域名、pubkey 带进新代码
