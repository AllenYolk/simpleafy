# 删除内置 chat agent，只保留 CLI agent 与薄写作通道

上游有两条 AI 路线：内置 agent（`simpleafy-agent` 的工具调用循环、会话、压缩、工具注册表，加上 chat 面板的 "内置 Assistant" 标签页）和经 ACP 接入的 CLI agent。simpleafy 删掉前者，只保留后者，且 CLI agent 只留 codex / pi / agy。写作类 AI（选区改写、幽灵补全）不需要 agent：它是一问一答、纯文本进出、不调工具、不记会话，所以只保留 `simpleafy-agent` 里一次性补全的部分（complete / wire / provider / stream）作为直连通道，没配 API key 时退回 pi 的 ACP 一次性调用。

## Considered Options

- 只走 pi 一次性调用、不留任何直连：代码最少，但每次请求都要等进程启动，幽灵补全（每次停顿都要请求）因此不可用——这是保留直连的决定性理由。
- 整个 `simpleafy-agent` 保留、只隐藏 chat：改动最小，但留下了不想要的那一大块。

## Consequences

- `simpleafy-agent` crate 被刻意砍成一半，别把 run / session / tools 加回来。
- 幽灵补全只走直连，不退回 pi；没配 API key 时补全不可用。
- 整篇审稿等工具库里的 AI 功能随工具库删除。
- chat 面板只剩 CLI agent 一个标签页。
