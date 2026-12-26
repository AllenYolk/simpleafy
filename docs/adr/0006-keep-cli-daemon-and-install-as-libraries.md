# 0006 — Keep desktop helper code in the CLI library

The public CLI has no `daemon` or `install` subcommand. The desktop app still uses library code under those names for helper paths, locks, credential file locations and inherited platform integration.

Keep one implementation of those conventions in `crates/simpleafy-cli`. Removing the modules would force the desktop app to duplicate them. Retaining the full daemon would bring back unused host registration, notifications, control sockets and login-item handling.

Review desktop callers before deleting these modules. See the [CLI reference](../cli.md) for the commands available to users.
