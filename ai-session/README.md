# Project AI conversations

Start with [the combined conversation](CONVERSATION.md), a chronological reading copy of user messages and assistant replies from all four project chats. [The full timeline](TRANSCRIPT.md) also includes textual tool requests and responses. It is a large file; use GitHub's Raw or Download view if the preview is truncated.

| Session | Scope | Complete textual activity |
| --- | --- | --- |
| 1 | Planning, architecture, local services, authentication | [Planning](01-planning.md) |
| 2 | Render deployment, hosted services, testing, submission | [Deployment](02-deployment.md) |
| 3 | Purchase-order entry and approval workflow | [Purchase orders](03-purchase-orders.md) |
| 4 | Interface refinements and document processing | [Interface](04-interface.md) |

The [export manifest](export-manifest.json) records source snapshot hashes, export hashes, counts, and exact UTC cutoffs. The merged timeline sorts by recorded UTC timestamp; every entry identifies its source session and local sequence. Each companion file retains the session's own order. Entries from concurrent chats may interleave.

## Disclosure

These are **redacted exports**. Credentials, password hashes, private contact details, and local home paths have explicit replacement markers. Long opaque hexadecimal values are masked conservatively, including some nonsecret IDs/hashes. Private assessment extracts and binary images/audio are replaced with omission markers. Runtime instructions, hidden reasoning, duplicate event records, and machine-only context are excluded. The original session records remain outside the repository.

The author used four concurrent project chats. No usage-limit explanation has been established for the additional sessions. This differs from the brief's request to use a single session unless a limit requires another one. Redactions also differ from its literal unedited-export requirement. Both differences are disclosed for evaluator review.

**Credential rotation has not been verified.** Redaction does not rotate or revoke credentials. No statement that credentials have been rotated is made in this submission.

The files capture the sessions through their recorded cutoffs, including unfinished work present at that point. Later messages and code changes require a refreshed export. A public chat share link is not included because no supported share/export action was available through the connected app tools. Inline autocomplete usage has not been confirmed by the author.
