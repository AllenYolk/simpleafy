pub(super) struct Builtin {
    pub(super) id: &'static str,
    pub(super) name: &'static str,
    pub(super) description: &'static str,
    pub(super) version: &'static str,
    pub(super) dist: BuiltinDist,
}

pub(super) enum BuiltinDist {
    Native {
        cmd: &'static str,
        args: &'static [&'static str],
        alt_cmds: &'static [&'static str],
    },
    Bridge {
        package: &'static str,
        cmd: &'static str,
        args: &'static [&'static str],
        node: u32,
    },
}

pub(super) const BUILTINS: &[Builtin] = &[
    Builtin {
        id: "codex",
        name: "Codex CLI",
        description: "Uses the agent's own CLI account and permissions.",
        version: "2.2.2",
        dist: BuiltinDist::Bridge {
            package: "@agentclientprotocol/codex-acp@2.2.2",
            cmd: "codex-acp",
            args: &[],
            node: 20,
        },
    },
    Builtin {
        id: "pi",
        name: "Pi",
        description: "Uses the agent's own CLI account and permissions.",
        version: "0.0.34",
        dist: BuiltinDist::Bridge {
            package: "pi-acp@0.0.34",
            cmd: "pi-acp",
            args: &[],
            node: 22,
        },
    },
    Builtin {
        id: "antigravity",
        name: "Antigravity CLI",
        description: "Serves ACP from the installed CLI.",
        version: "1.5.0",
        dist: BuiltinDist::Native {
            cmd: "agy",
            args: &["acp"],
            alt_cmds: &[],
        },
    },
];
