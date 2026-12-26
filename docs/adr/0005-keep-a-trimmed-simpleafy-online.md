# 0005 — Keep the Overleaf import client

An Overleaf import needs a session, a connection and a project fetch. Keep those parts of `crates/simpleafy-online` as a separately buildable library. The imported project becomes a local copy. Changes to it do not sync back to Overleaf.

Moving these operations into the desktop crate would duplicate session and retry handling. Keeping the full collaboration and synchronization implementation behind hidden commands would leave unreachable code. Remove the remaining client if the product drops import support.
