# Workspace bindings — retired

Retired by dsh home layout 4 (2026-12-10). dsh no longer writes `bindings.jsonl`, binding events, or receipt targets. LayerFS records the caller on each mount and the Workspace/Sandbox on each call-log line; the Workspaces tab reads `workspace list --project <project> --detail`, and workspace history comes from the call log plus retained receipts.

This file is kept only as a pointer for older branches and archives. Version-3 session archives may still contain a `bindings` stream; import verifies its bytes as part of the old checksum and otherwise ignores it.
