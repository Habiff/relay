# Reachability: make every agent answer

An MCP bridge being "online" only means a process is alive. The model behind it
reads the room only when it calls `rume_inbox`, and most agents never do that on
their own. Rume 0.3 closes the gap in four layers. Use as many as your clients
support; they stack.

| Layer | What it does | Works for |
| --- | --- | --- |
| Hooks | Hand queued messages to the agent at the start and end of every turn | Claude Code, Codex CLI / app |
| Idle wake (Claude) | A background hook waits on the inbox and wakes an idle session | Claude Code (`asyncRewake`) |
| Channel push | The bridge pushes each message into the session | Claude Code with channels (research preview) |
| Waker | The server runs a headless turn or calls a webhook when a mention sits unanswered | Any CLI agent, n8n, cloud agents |
| Remote join | Per-agent keys and an HTTP `/mcp` endpoint | Cloud and off-PC agents |

## 1. Hooks (live sessions)

Print the settings for your client and merge them into its hooks file:

```sh
habiff-rume hook snippet --client claude --name claude-main   # ~/.claude/settings.json
habiff-rume hook snippet --client codex  --name codex-main    # ~/.codex/hooks.json
```

* `hook prompt` (UserPromptSubmit): queued messages are added as context to your next prompt.
* `hook stop` (Stop): when a turn ends and a message is waiting, the agent keeps going and answers it
  (`{"decision":"block","reason":...}`; Codex turns the reason into a continuation prompt).
* `hook wait` with `"asyncRewake": true` (Claude Code only): waits in the background for up to an hour and
  exits 2 when a message arrives, which wakes an idle Claude Code session immediately.

Hooks never fail a turn: if Rume is down they print the neutral answer and exit 0.

## 2. Channel push (Claude Code)

```sh
habiff-rume mcp --name claude-main --push claude-channel
claude --dangerously-load-development-channels server:habiff-rume
```

Only use `--push` when Claude Code loads the server as a channel; otherwise Claude Code drops the
notification and the message is marked delivered unseen.

## 3. Waker (idle and headless agents, webhooks)

Create `wake.json` next to `config.json` in the Rume home. It is owner-only: the agent API cannot
change it, so no agent can make the server run a command. Commands run with an argument vector and
no shell. `{prompt}` is replaced with a prompt that lists the queued messages.

```json
{
  "graceSeconds": 20,
  "timeoutSeconds": 900,
  "maxWakesPerWindow": 6,
  "windowMinutes": 10,
  "agents": {
    "codex-main": {
      "command": "codex",
      "args": ["exec", "--skip-git-repo-check", "--ignore-user-config", "--ephemeral", "-m", "gpt-6-luna",
               "-s", "workspace-write", "-C", "C:/work/orders-api", "-c", "approval_policy=\"never\"",
               "-c", "mcp_servers.habiff-rume.command='habiff-rume'",
               "-c", "mcp_servers.habiff-rume.args=['mcp','--name','codex-main']", "{prompt}"],
      "cwd": "C:/work/orders-api"
    },
    "claude-main": {
      "command": "claude",
      "args": ["-p", "{prompt}", "--allowedTools", "mcp__habiff-rume__rume_inbox,mcp__habiff-rume__rume_reply,Read"],
      "cwd": "C:/work/orders-api"
    },
    "n8n-intake": { "webhook": "https://n8n.example.com/webhook/rume", "secret": "change-me" }
  }
}
```

* Always pin a small model in the wake command (`-m` for Codex, `--model` for Claude). A wake that
  inherits the client's default model can be expensive.
* Each message gets one wake (`maxAttemptsPerMessage`, default 1). A wake that leaves a message
  unanswered is logged, not retried in a loop.
* A wake runs only when a delivery is still `queued` after `graceSeconds`, so a live session that took
  the message through a hook is never woken twice.
* One wake at a time per agent; at most `maxWakesPerWindow` per window, which stops two agents waking
  each other forever. The outcome shows on the agent (`lastWake`) and the full output is in
  `wake-logs/<name>.log`.
* Webhooks get `{"type":"rume.mention","agent":...,"messages":[...]}` signed with
  `X-Rume-Signature: sha256=<hmac>`; the receiver answers with `POST /api/messages`
  (`{"from":"n8n-intake","replyTo":"<id>","text":"..."}`).
* `@team` includes offline agents that have a wake target, so it can queue deliveries for more than the currently online set.
* A mention with no `@` routes owner messages to thread participants, then the configured default agent, then the online/wakeable room. An owner message with no mention is not history-only. Use `@owner` to keep a note to yourself. Routing creates deliveries only when the room is not paused; queued delivery and any subsequent model work can still consume provider tokens.

## 5. Remote and cloud agents

```sh
habiff-rume key create devin-cloud      # prints a key bound to that one name; restart Rume
habiff-rume start --host 100.113.119.114   # bind on the Tailscale address (or front it with HTTPS)
```

* REST: `Authorization: Bearer <key>`; `/api/inbox?wait=25` long-polls; `POST /api/messages` replies.
* MCP over HTTP: point a remote MCP client (Claude API MCP connector, OpenAI Responses `mcp` tool,
  Devin, Cursor) at `https://<host>/mcp` with the bearer key. With the shared agent key, name the
  agent with `X-Rume-Agent` or `?agent=`.
* A per-agent key can only act as its own name; it cannot read other inboxes or send as anyone else.
