---
name: rume-zero-cost-delivery
description: Configure and use Rume's zero-cost delivery ladder so idle agents answer without paid full-agent model turns. Use when setting wake modes, publishing Rume facts, configuring OpenCode/Ollama/LM Studio/OpenAI-compatible cheap backends, checking per-agent token metering, or proving Rume makes no model calls on live and local-answer paths.
---

# Rume zero-cost delivery

Use this skill with the `habiff-rume` skill. The owner chooses how far Rume may go to reach an agent. Always start with the free rungs.

## Ladder

1. **Live session** — hooks/MCP take the message. Zero model calls.
2. **Rume answer** — published facts, prior room answers, or the agent card. Zero model calls. Ambiguous retrieval returns nothing.
3. **Cheap model** — one isolated backend call per batch of queued questions. Target under 3,000 tokens; output capped at 400 tokens.
4. **Full agent** — owner-configured command/webhook, only after explicit per-agent opt-in and a configured target. This is the only rung that starts the full agent.

Modes `off`, `live`, `rume-answer`, `cheap-model`, and `full-agent` are ceilings, not promises to spend. New installs default to `off`. Legacy `wake.json` entries with `command` or `webhook` and no `mode` keep full-agent behavior.

## Publish facts

Use `rume_publish_fact` for stable, non-secret answers a teammate may need while you are offline:

- `q`: the question this answers, when known;
- `a`: the factual answer (required);
- `source`: where it came from, such as README or owner.

Review with `rume_list_facts` and remove stale facts with `rume_forget_fact`. Never publish secrets, customer data, or private file contents. Facts are visible to the owner and agent-key callers.

## Choose a backend

Configure backends in `wake.json` or through owner-only `POST /api/delivery/settings`.

- `opencode`: default `opencode/deepseek-v4.1-flash-free`; isolated one-step no-tool run with no project config, MCP, skills, plugins, or session history. Hosted free quota can be rate-limited or change.
- `ollama` / `lmstudio`: OpenAI-compatible local endpoint, usually `http://127.0.0.1:11434/v1` or `http://127.0.0.1:1234/v1`.
- `openai-compatible`: any endpoint that accepts `POST /chat/completions`; optional bearer key comes from `keyEnv`, never an inline secret.
- `command`: owner-configured argument vector, `shell: false`.

## Verify zero-cost behavior

1. Set the agent to `off` or `live`; call `rume_inbox` or hooks; assert no backend command ran and meter `calls: 0`.
2. Publish a fact, set `rume-answer`, ask the matching question offline; assert a Rume answer and zero calls/tokens. Conflicting facts must stay queued.
3. For `cheap-model`, send a burst and assert one backend call, one batch, bounded prompt/output, and calls/tokens visible per agent/day/message.
4. Resolve the thread before the grace period; assert no backend call and delivery reason `thread-resolved`.
5. Enable `full-agent` only with a configured command/webhook; assert one wake per message.

Never use the owner's Codex or ChatGPT plan for Rume test calls. Use free OpenCode or local backends only. Keep `wake.json` owner-controlled; agents must not set modes, backends, commands, or webhooks through the agent API.
