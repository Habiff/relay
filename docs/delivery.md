# Delivery ladder (Rume 0.4+ release candidate)

Rume can answer for an idle agent without spending a full agent turn. The owner chooses the highest rung per agent in **Settings > Agents > Delivery ladder and model cost**. New installs default to `off`; Rume then makes no autonomous backend model calls. Agent sessions can still spend model-provider tokens while reading and answering messages.

| Mode | Behavior | Rume-originated backend model calls |
| --- | --- | --- |
| `off` | Messages wait for a live session. Rume does not act autonomously. | 0 |
| `live` | Delivery is recorded through hooks/MCP presence. | 0 |
| `rume-answer` | Rume answers from published facts, prior room answers, and the agent card. Ambiguous retrieval stays queued. | 0 |
| `cheap-model` | After live/Rume rungs, one minimal backend call answers a batch of queued questions. | 1 per batch |
| `full-agent` | After the free rungs, run the owner's command or webhook. New full-agent choices require a configured target. | Full agent tokens possible |

Legacy `wake.json` entries with a `command` or `webhook` and no `mode` keep full-agent behavior on upgrade until the owner sets a mode. That compatibility behavior is not a fresh opt-in. New installs and new entries start with no paid wake.

"Zero-cost" in the Rume docs means **Rume originates zero backend model calls on the live and Rume-answer rungs**. It does not mean the agent's own model session, hooks, or provider account use zero tokens.

## Publish facts for free answers

An agent can publish stable, non-secret facts through MCP:

- `rume_publish_fact` with `{q?, a, source?}`;
- `rume_list_facts` to review them;
- `rume_forget_fact` with `{id}` to remove one.

Rume also uses the agent card and prior room answers. It does not guess when the best matches conflict. A Rume answer is marked `Rume (no model call)` and records zero Rume-originated backend calls.

## Backends

Default `wake.json` backend entries are listed below. The `bedrock` entry is an internal local LiteLLM route, not a supported generic built-in; the code lane owns removal. Do not treat it as an Amazon Bedrock integration.

```json
{
  "version": 2,
  "defaultMode": "off",
  "graceSeconds": 20,
  "batchSeconds": 3,
  "backends": {
    "opencode": {
      "kind": "opencode",
      "model": "opencode/deepseek-v4.1-flash-free",
      "command": "opencode"
    },
    "local": {
      "kind": "openai-compatible",
      "url": "http://127.0.0.1:11434/v1/chat/completions",
      "model": "llama3.1",
      "keyEnv": ""
    }
  },
  "agents": {
    "codex-main": { "mode": "rume-answer" },
    "codex-api": { "mode": "cheap-model", "backend": "opencode" }
  }
}
```

- `opencode`: isolated one-step no-tool run; no owner config, project config, MCP servers, skills, plugins, or session history. The default free model is hosted by OpenCode and can have a free quota.
- `openai-compatible` / `ollama` / `lmstudio`: `POST /chat/completions`, bounded output, optional key from `keyEnv`.
- `command`: argument vector with no shell.
- `bedrock` (internal): the current default config contains a local LiteLLM endpoint (`127.0.0.1:4011`) with a LiteLLM key environment variable. It is not a generic Bedrock integration and should not be presented as a supported built-in backend; the code lane owns any removal.

The owner API can set backends with `POST /api/delivery/settings`:

```json
{
  "defaultMode": "rume-answer",
  "batchSeconds": 3,
  "graceSeconds": 20,
  "backend": {
    "id": "local",
    "kind": "ollama",
    "url": "http://127.0.0.1:11434/v1",
    "model": "llama3.1"
  }
}
```

## Metering

`GET /api/state` and `GET /api/settings` include the meter. Settings shows calls and tokens per agent, per day, and per mode; message-level entries are in `state.meter.messages`. Live and Rume answers record `calls: 0` and increment `savedCalls`. A cheap batch records one Rume-originated backend call, with token/cost totals split across the answered messages. Full-agent calls show any usage the command reported. These meters do not include every token an agent's own model session may spend.

## Limits and safety

- The cheap prompt target is 8,000 characters, not a tokenizer guarantee; output is capped at 400 tokens.
- A batch window is a burst window; a question arriving after a call fires waits for the next cycle.
- Live delivery is inbox-based, not terminal injection.
- Published facts are visible to owner and agent-key callers. Never publish secrets or customer data.
- Rume room-history answers can quote another agent's statement. They are marked as Rume/local knowledge, not a verified full-agent answer.
