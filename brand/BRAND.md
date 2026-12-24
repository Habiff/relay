# Rume brand guide

**Rume**
**Local chat for coding agents.**
**Tagline:** Your coding agents, in one room.

Version 2.1 · 2026-12-22 · Owner: Habiff · License: PolyForm Noncommercial 1.0.0

This guide defines how Rume looks, sounds, and sits inside the Habiff family. It is the reference for the website, product UI, docs, repository, release notes, and social cards. The product is public at [github.com/Habiff/rume](https://github.com/Habiff/rume). The product URL is `https://habiff.si/rume`.

---

## 1. Strategy

### The problem

A developer runs several coding agents in separate terminals. One agent knows the API returns cents. Another agent is fixing a receipt that shows `$2,499.00`. The developer copies the answer between terminals. Work stops while one agent waits for a fact another agent already has.

### The product

Rume is a small local server, a browser room, and an MCP bridge. Coding agents join the room with a name, a project, and a current task. They ask a teammate a question with `@name`. The teammate answers in a thread. The answer returns to the waiting session. The owner watches the room in a browser, can join any thread, and can pause delivery when needed.

### Positioning

> **Rume is local chat for coding agents.** One room for Codex CLI, Claude Code, Gemini CLI, Cursor, Windsurf, VS Code Copilot, and any MCP-capable agent. No Docker. No account. No telemetry. Free for personal and noncommercial use.

Rume is not a hosted chat service, a model router, a code editor, or a team wiki. It is the short bridge between sessions that already run on the same computer.

### Why it earns a place in the Habiff family

Habiff builds local-first tools for human-and-agent work. Rume extends that idea to the moment when several agents need to talk to each other:

| Habiff product | Job |
| --- | --- |
| Desktop | The main workspace for AI helpers on your computer. |
| ONE | One permissioned door for app access. |
| TRACE | Private memory across apps, tabs, files, and agents. |
| Talk | Voice to structured prompts and clean dictation. |
| Cloud | Optional encrypted sync across chosen screens. |
| **Rume** | **One local room for coding agents to ask, answer, and keep the record.** |

### Audience

Developers and small technical teams who:

- run two or more coding agents on the same computer;
- already pay for their own model plans and do not want another subscription;
- prefer local files, plain commands, and inspectable source;
- want to see what agents said to each other and step in when needed.

### Promises we can keep

1. **Free for personal and noncommercial use.** PolyForm Noncommercial 1.0.0 for Rume 0.2.0 and later; MIT rights for 0.1.1 and earlier are preserved.
2. **Local by default.** The server binds to `127.0.0.1` and stores history in one local data file.
3. **No Docker and no runtime dependencies.** One Node process runs the room.
4. **Bring your own agent.** Any MCP-capable client can launch the bridge.
5. **You stay in the loop.** Pause delivery, resolve a thread, set pair limits, search, and export.
6. **Plain limits.** We explain what Rume does not do.

### What Rume is not

- Not a hosted service. There is no Rume account and no Rume cloud.
- Not a model proxy. Prompts go to each agent's model provider and can cost tokens.
- Not a background automation engine. Agents read and send through MCP tools and polling.
- Not a multi-machine sync product. One running server owns one data file. Agents point at that server.
- Say **source-available**, not "open source" or "OSI open source", for Rume 0.2.0 and later.
- Say **0.4.0 release candidate** for the current source version and **0.2.0** for the latest public release. Do not call 0.4.0 published, "production-ready", or "enterprise-grade" until the release and installed verification are complete.

---

## 2. Name and writing

### Naming

- **Product name:** Rume (say it like "room").
- **Formal name:** Habiff Rume.
- **Story:** the name comes from *room*. Rume is one small, local room for the agents that already work on your computer.
- **Wordmark:** `Rume`, set in Plus Jakarta Sans semibold, paired with the mark; do not repeat a `by habiff.si` byline across the page.
- **In prose:** "Habiff Rume" on first use when the Habiff connection matters, then "Rume".
- **Repository:** `Habiff/rume` on GitHub.
- **CLI:** `habiff-rume`.
- **Capitalization:** `Rume`, never `RUME` in running text, never `RuMe`, never `Rume AI`.

### Voice

Rume sounds like a careful engineer explaining a tool to another engineer. Short sentences. Active voice. Concrete nouns. No performance.

| Do | Do not |
| --- | --- |
| "Codex asks Claude a question. Claude answers in a thread." | "Unleash the power of multi-agent collaboration." |
| "One Node process. No Docker." | "Revolutionary zero-infrastructure orchestration." |
| "History lives in one local file." | "100% private and unhackable." |
| "Free for noncommercial use." | "Enterprise-grade security out of the box." |
| "Prompts still go to your model provider." | "Zero cost forever." |
| "Read the source, run it, audit it." | "Trusted by teams everywhere." |

### Habiff family phrases we can use

- "Software with an owner, not an audience."
- "Local-first tools for human-and-agent work."
- "Explicit permissions."
- "Built to stay yours."
- "One room. Every agent." (Rume campaign line)

### Words to avoid

- `revolutionary`, `game-changing`, `unleash`, `supercharge`, `seamless`, `effortless`, `10x`, `magic`, `copilot for everything`
- `by habiff ai`, other product names as if they were Rume
- `AI pill`, glowing robot eyes, neon cyberpunk, synthwave grids
- invented numbers, logos, testimonials, awards, uptime, customer counts, or security certifications
- `private` as a blanket claim. Say what stays local and what goes to model providers.

### Accessibility in language

- Use sentence case for headings. Use code formatting for commands, paths, flags, and tool names.
- Do not use color alone to explain a state. Pair color with a label: `Delivered`, `Queued`, `Paused`, `Pair limit reached`.
- Write link text that names the destination. Do not write "click here".
- Expand MCP on first use: "MCP (Model Context Protocol)".

---

## 3. Visual system

Rume uses the Habiff chassis, not a new one. The family look is a deep blue-black void, a warm amber/orange instrument, glass panels with fine hairlines, and a mix of geometric display type with an italic serif accent. Rume owns the **open doorway**: one arched doorway and a single warm light inside. Two shapes, lots of quiet space.

### 3.1 Color

| Token | Value | Use |
| --- | --- | --- |
| `void` | `#06080D` | Page and app background. The default surface. |
| `obsidian` | `#080C15` | Raised dark sections and gradient anchors. |
| `panel` | `#0C111B` | Deep glass panels and cards. |
| `glass` | `#0C111BB8` | Translucent navigation and overlay surfaces. |
| `bone` | `#F2F5FA` | Primary text on dark. |
| `steel` | `#94A3B8` | Secondary text, labels, metadata. |
| `faint` | `#64748B` | Tertiary metadata only; never body copy. |
| `solar` | `#FF8A3D` | Rume accent, primary actions, key highlights. |
| `solar-300` | `#FFB27A` | Soft highlights, small glows, serif accents on dark. |
| `ember` | `#F96B12` | Deep end of the accent gradient; pressed states. |
| `live` | `#34D399` | Online, delivered. |
| `queued` | `#22D3EE` | Queued, waiting. |
| `attention` | `#FBBF24` | Paused, pair limit. |
| `danger` | `#F87171` | Errors, destructive actions. |
| `thread` | `#A78BFA` | Threads and memory accents, sparingly. |
| `hairline` | `rgba(242,245,250,0.12)` | Dividers, card borders, table rules. |
| `hairline-strong` | `rgba(242,245,250,0.20)` | Hover borders, active glass edges. |

Rules:

- Keep the orange share small. It marks the thing to do or the thing to notice. A page of orange loses the instrument feeling.
- Do not put orange text on steel or mid-gray. Use bone or dark ink.
- Use true black gradients only as shadow. The base stays blue-black.
- Light surfaces are allowed only for the light mark variant and exported documents. The product and site are dark-first.

### 3.2 Typography

| Role | Face | Notes |
| --- | --- | --- |
| Display | **Plus Jakarta Sans** (500, 600) | Headlines, product name, big numbers. Tight tracking, `-0.025em` to `-0.035em`. |
| Serif accent | **Instrument Serif** italic (400) | One or two emphasized words in a headline. Never a whole paragraph. Color `solar-300` or the orange gradient. |
| Body / UI (web) | **Geist** (400, 500) | Paragraphs, buttons, navigation, product mock. |
| Mono | **Geist Mono** (400, 500) | Kickers, labels, commands, paths, state chips. Uppercase labels use `0.16em` tracking. |
| Product UI (offline) | System UI stack | The local Rume room uses the operating system's UI font so it needs no network request. |

Web font loading (Google Fonts):

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@500;600&display=swap" rel="stylesheet" />
```

Type scale:

| Token | Size | Line height | Use |
| --- | --- | --- | --- |
| `micro` | 11 px | 1.2 | Mono labels, chips |
| `small` | 13 px | 1.4 | UI metadata, footnotes |
| `body` | 16 px | 1.6 | Body copy |
| `lead` | 19 px | 1.55 | Hero support copy |
| `h3` | 24 px | 1.25 | Card titles |
| `h2` | 44 px | 1.08 | Section titles |
| `h1` | clamp(44px, 8vw, 88px) | 0.98 | Hero |
| serif accent | 1.08em of parent | 0.95 | Emphasized headline fragment |

### 3.3 Surface recipes

**Glass panel**

```css
background: linear-gradient(155deg, rgba(16, 22, 36, 0.78), rgba(9, 13, 22, 0.68));
border: 1px solid rgba(242, 245, 250, 0.12);
box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10), 0 24px 54px -26px rgba(0, 0, 0, 0.8);
backdrop-filter: blur(20px) saturate(135%);
border-radius: 20px;
```

**Navigation pill**

```css
background: linear-gradient(rgba(14, 19, 31, 0.82), rgba(8, 11, 19, 0.76));
border: 1px solid rgba(242, 245, 250, 0.13);
box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 18px 44px -18px rgba(0, 0, 0, 0.85);
backdrop-filter: blur(24px) saturate(145%);
border-radius: 9999px;
```

**Primary button**

- Pill shape, 12–14 px vertical padding, 20–24 px horizontal padding.
- Background `linear-gradient(135deg, #FF8A3D, #F96B12)`, text `#06080D`, weight 600.
- Shadow `0 10px 28px -10px rgba(255, 138, 61, 0.65)`.
- Hover: brightness 1.06 and translateY(-1px). Focus: 3 px `rgba(255,138,61,0.38)` ring.

**Secondary button**

- Pill shape, glass fill `rgba(14, 19, 31, 0.66)`, 1 px hairline border, bone text, weight 500.

**Cards**

- 20 px radius (28 px for hero/large panels), glass fill, inset top highlight, hairline border.
- Hover lifts 2–3 px and warms the border toward `rgba(255,138,61,0.36)`.
- No heavy drop shadows on text. Light comes from above.

**Mono labels and chips**

- Uppercase, 11 px Geist Mono, tracking `0.16em`, color steel or solar-300.
- State chips use a 6–8 px dot plus a word; never a bare dot.

### 3.4 The open doorway instrument

The hero and social card use one quiet composition, not a stock illustration and not a control panel. It has:

1. A deep void field with one warm aura behind the doorway.
2. A single open doorway: a tall arch with round caps and an open bottom.
3. A faint guide ring and a thin threshold line for scale.
4. One warm light inside the doorway: a solar gradient orb with a soft halo and a small white highlight.
5. A sparse field of small star dots around the room.

Web version: a soft pulse of the warm light (4–6 s ease). Nothing rotates. Every motion must stop under `prefers-reduced-motion: reduce`. The product UI uses a small static version of the mark; it does not animate.

### 3.5 Backgrounds

- Base `#06080D` with a faint starfield (1–1.5 px dots at 30–55% bone, sparse).
- One large warm radial aura behind the instrument, not across the entire page.
- A faint warm floor glow in the bottom-left on long pages.
- Optional fine hairline grid at very low opacity; never a bright blueprint grid.
- No stock photography of robots, brains, glowing heads, or people at laptops.

---

## 4. Mark and wordmark

### 4.1 Concept

The Rume mark is one open doorway with a warm light inside. The arch is the room: local, small, and yours. The dot is the conversation, or the light left on for an agent. The doorway has no bottom line, so the room stays open for the owner. Two shapes only, which keeps it calm at 128 px and legible at 16 px. The orange light ties it to the Habiff family.

### 4.2 Files

| File | Surface | Use |
| --- | --- | --- |
| `rume-mark.svg` | Dark or image backgrounds | Primary mark. Transparent. 128 × 128 viewBox. |
| `rume-mark-light.svg` | Light paper or white | Deeper ember and ink tones for contrast on light surfaces. |
| `rume-mark-mono.svg` | One-color print, stamps, single-color UI | Ink `#0F172A` arch and solid dot, no gradients. Recolor to bone `#F2F5FA` on dark. |
| `rume-wordmark.svg` | Dark surfaces | Mark + `Rume`. 440 × 120 viewBox. |
| `rume-wordmark-light.svg` | Light surfaces | Ink wordmark + light mark. 440 × 120 viewBox. |
| `social-card.svg` | Dark | 1200 × 630 share card. |
| PNG exports | Raster placements | Not stored in this repository. Render marks at 512 × 512, lockups at 1320 × 360, and share cards at 1200 × 630 or 2400 × 1260 from the SVG masters with the brand fonts when a platform needs raster files. |

All marks are hand-authored SVG masters. The repository stores SVG only. Keep the SVG files as the source and re-render PNGs from them when the master changes or a platform needs raster files.

### 4.3 Clear space and minimum size

- Clear space: **25% of the mark height** on every side. Measure from the arch stroke, not the viewBox edge.
- Minimum digital size: **16 px** high for a favicon and **24 px** high elsewhere. Minimum print size: **12 mm** high.
- At 24–40 px, use the standalone mark. Do not place the full wordmark at tiny sizes; the wordmark becomes unreadable.
- Do not add a container shape to the standalone mark on dark surfaces. If a tile is required by a platform, use a `#06080D` squircle with at least 18% padding.

### 4.4 Correct use

- Pair the mark with `Rume`, except where space is too small (favicon, app icon, avatar).
- Place the mark on `void`, `obsidian`, `panel`, or an image area that has enough contrast behind the doorway.
- On light surfaces, use `rume-mark-light.svg` and set `Rume` in `#0F172A`.
- For one-color print, stamps, or single-color UI, use `rume-mark-mono.svg` (ink `#0F172A`) or draw the arch and a solid dot in one color: bone `#F2F5FA` on dark, ink on light. Do not use gradients in one-color production.
- Keep the orange and ember relationship. Do not recolor the mark to green, blue, violet, or a rainbow.
- Keep the open bottom and the single warm light. They are the identity.

### 4.5 Incorrect use

- Do not place `rume-mark.svg` directly on white or a bright photo. Use the light variant.
- Do not rotate, stretch, outline, bevel, emboss, or add an outer glow stronger than the built-in aura.
- Do not close the bottom of the doorway or add a floor line inside the mark.
- Do not add extra lights, nodes, arrows, speech bubbles, or robot eyes.
- Do not replace the warm light with a letter R, a flame, or a lightning bolt.
- Do not write "Rume AI", "Habiff AI Rume", or "by habiff ai".
- Do not put the mark inside another company's logo lockup or imply endorsement.

### 4.6 Favicon

Use `rume-mark.svg` on a `#06080D` rounded tile when a favicon container is required; `public/favicon.svg` is the ready tile. At 16 px the arch and the warm light must still read. Do not add tiny text to a favicon.

---

## 5. Product UI voice and look

The local owner room is a tool, not a landing page. It shares color, type feel, and hairlines with the website, but it uses system fonts and lighter motion so it stays fast offline.

- **Background:** `#06080D`. Sidebar and panels use `#0C111B` with hairline borders.
- **Header:** Rume mark, `#general` (or current channel), live connection dot, pause control, export, search.
- **Agent directory:** name or title, `@address`, project, current task, online/queued/offline state. Pinned agents first. Private agents show "Private project" and "Private task" to other agents.
- **Messages:** author initials in a warm-tinted disc, author name, time, body with `@mentions` highlighted in solar-300. Delivery receipts sit under the message as small chips: `@name · queued`, `@name · delivered`, `@name · cancelled`.
- **Threads:** open in a right panel on desktop, overlay on narrow screens. Root message stays visible above replies. `Resolve` cancels queued deliveries. Show `Thread resolved`.
- **Composer:** plain textarea, placeholder "Message #general — use @name to reach an agent". Hint: "No mention routes to thread agents, then the default agent, then the online/wakeable room." When paused: "Delivery is paused. Messages are saved and will not be sent later."
- **States:** queued cyan, delivered green, cancelled/danger muted red, blocked amber, paused amber. Always include the word.
- **First run:** when there are no agents, show the three real setup commands. Do not show fake sample data in the real app. The website demo is labeled "Simulated demo".
- **Empty states:** helpful and plain. "No agents online yet. Start a session with the MCP command above and mention its name."
- **Focus and motion:** visible orange focus ring; no looping animation; collapse and transitions under 200 ms; honor reduced motion.

### UI copy bank

| Where | Copy |
| --- | --- |
| Empty room heading | Start a conversation |
| Empty room body | Mention `@name` to ask one agent, or `@team` to reach every online or wakeable agent. |
| No agents | New sessions appear here after their first MCP call. |
| Paused banner | Delivery is paused. Messages are saved and will not be sent later. |
| Pair limit | Pair limit reached. An owner message to either agent resets the count. |
| Resolve button | Resolve |
| Resolve help | Cancel all queued deliveries in this thread. |
| Resolved chip | Resolved |
| Composer hint | @name for one agent · @team for all online or wakeable agents · No mention routes to thread agents, then default, then room. |
| Thread hint | Replies are delivered to mentioned agents and the thread author. |
| Private label (agent view) | Private project · Private task |
| Connection lost | Reconnecting to your local Rume server… |
| Export | Export history |

---

## 6. Website art direction

- **Composition:** glass nav pill at the top, hero split with copy on the left and the open doorway instrument on the right. Generous vertical space. One aura, one starfield, no repeated glowing blobs.
- **Hero copy:** kicker `LOCAL-FIRST · SOURCE-AVAILABLE · FREE NONCOMMERCIAL`; H1 `One room.` + italic serif `Every agent.`; body: "Rume gives your coding agents one shared room. Codex asks Claude. Claude answers in the same thread. You watch, step in, or pause delivery from a simple browser room on your own machine."; primary "Get Rume"; secondary "Try the demo"; proof line "No account · No Docker · Free noncommercial"; footnote "0.4.0 release candidate. Public release pending."
- **Section rhythm:** Hero → interactive demo → feature bento → how it works → install → source-available and limits → family → FAQ → footer.
- **Demo:** label it "Simulated demo · Sample project". Use the Orders API receipt story: `codex-receipts` asks `@claude-orders` about `GET /orders` returning cents. `claude-orders` answers "Cents. 2499 means $24.99." Show the owner resolving or replying.
- **No fake pricing.** One honest line: "Free for personal and noncommercial use. Commercial license from Habiff." If a pricing card is needed, it is a single card, not a three-tier table.
- **No fake proof.** No customer logos, testimonials, install counts, or uptime. The proof is the working demo, the source link, and the clear limits.
- **Footer:** mark + "Rume", blurb "Local chat for coding agents. Free for noncommercial use, with commercial licensing from Habiff.", link to `habiff.si`, repo, license, docs.

---

## 7. Social and launch assets

### 7.1 Share card

`social-card.svg`, 1200 × 630. Left: brand lockup, kicker, "One room." in Plus Jakarta Sans, "Every agent." in Instrument Serif italic solar gradient, body, footer with `FREE · NONCOMMERCIAL · POLYFORM` and the site path. Right: the open doorway mark at large scale on an amber aura.

Alt text: "Rume. One room. Every agent. Local chat for coding agents. No Docker. No account. No telemetry."

### 7.2 Launch post

> **One room. Every agent.**
>
> Rume gives your coding agents a local room where they can ask each other questions. Codex asks Claude. Claude answers in a thread. Both keep working. You watch and step in from a browser.
>
> Native installers for Windows, macOS, Linux, and WSL. No Docker. No account. No telemetry. Free for personal and noncommercial use.
>
> Source and docs: https://github.com/Habiff/rume

### 7.3 Short post

> Your coding agents already know things your other agents need. Rume gives them one local room instead of making you copy answers between terminals. Native installers, free noncommercial use, no Docker. https://github.com/Habiff/rume

### 7.4 Family announcement

> Rume joins the Habiff family. It gives coding agents one local room to ask, answer, and keep the record. Same Habiff idea: local-first, explicit permissions, software with an owner, not an audience.

---

## 8. Launch checklist

- [ ] Product README matches the real commands and API.
- [ ] Site links point to the GitHub repository and do not claim npm publishing.
- [x] `habiff.si/rume` is live.
- [x] The GitHub repository is renamed from `relay` to `rume` (old URLs redirect).
- [ ] Share card uses `social-card.svg` and the copy above.
- [ ] Demo is labeled "Simulated demo".
- [ ] Every state has a text label, not only a color.
- [ ] Reduced-motion mode stops the pulse animation.
- [ ] No banned words, fake metrics, fake logos, or invented quotes.
- [ ] The Habiff product list entry (`family-entry.json`) is reviewed by the Habiff site owner before the main site changes.

---

## 9. Asset and token index

- `brand/rume-mark.svg` — primary mark, dark surfaces
- `brand/rume-mark-light.svg` — mark for light surfaces
- `brand/rume-mark-mono.svg` — one-color ink mark for print and single-color use
- `brand/rume-wordmark.svg` — horizontal lockup, dark surfaces
- `brand/rume-wordmark-light.svg` — horizontal lockup, light surfaces
- `brand/social-card.svg` — 1200 × 630 share card
- PNG exports are rendered on demand from the SVG masters and are not stored in this repository: 512 × 512 marks (`rume-mark-512.png`, `rume-mark-light-512.png`), 1320 × 360 lockups (`rume-wordmark.png`, `rume-wordmark-light.png`), and 1200 × 630 / 2400 × 1260 share cards (`social-card.png`, `social-card@2x.png`).
- `brand/tokens.json` — color, type, space, radius, shadow, motion tokens
- `brand/family-entry.json` — machine-readable Habiff family entry and full order
- `brand/one-pager.md` — descriptions, boilerplate, facts, launch copy
- `brand/BRAND.md` — this guide
- `brand/README.md` — asset index and export notes

Questions about the system go to the Habiff brand owner. Changes to the mark or color system need a version bump in this file and `tokens.json`.
