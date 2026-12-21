# Rume brand kit

**Rume by habiff.si** · Local chat for coding agents · [source](https://github.com/Habiff/relay)

This folder is the complete brand kit for Rume, the Habiff family product for coding-agent chat. Start with [BRAND.md](BRAND.md) for strategy, voice, color, type, mark usage, and launch rules. Use [tokens.json](tokens.json) for code. Use [one-pager.md](one-pager.md) for descriptions and launch copy.

## Assets

| File | Format | Size / viewBox | Use |
| --- | --- | --- | --- |
| [rume-mark.svg](rume-mark.svg) | SVG | 128 × 128 | Primary mark on dark or image backgrounds |
| [rume-mark-light.svg](rume-mark-light.svg) | SVG | 128 × 128 | Mark on light backgrounds |
| [rume-mark-mono.svg](rume-mark-mono.svg) | SVG | 128 × 128 | One-color mark (ink) for print, stamps, single-color UI |
| [rume-wordmark.svg](rume-wordmark.svg) | SVG | 440 × 120 | Horizontal lockup on dark surfaces |
| [rume-wordmark-light.svg](rume-wordmark-light.svg) | SVG | 440 × 120 | Horizontal lockup on light surfaces |
| [social-card.svg](social-card.svg) | SVG | 1200 × 630 | Share card master |
| [tokens.json](tokens.json) | JSON | Design tokens | Color, type, space, radius, shadow, motion |
| [family-entry.json](family-entry.json) | JSON | Family entry | Ready entry and ordering for the Habiff product list |
| [one-pager.md](one-pager.md) | Markdown | — | 100 / 30 / 10-word descriptions, boilerplate, facts, launch copy |
| [BRAND.md](BRAND.md) | Markdown | — | Full brand guide |

![Rume share card](social-card.svg)

## Quick use

### On a dark page

```html
<a href="https://github.com/Habiff/relay" aria-label="Rume by habiff.si">
  <img src="/brand/rume-wordmark.svg" alt="Rume by habiff.si" width="220" height="60" />
</a>
```

### As a favicon

```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
```

`public/favicon.svg` is the ready tile: the doorway mark on a `#06080D` rounded square. Use it for favicons and app icons. Use `rume-mark-light.svg` only for an inline mark on a light page header; the favicon tile stays dark.

### Share card meta tags

```html
<meta property="og:title" content="Rume — One room. Every agent." />
<meta property="og:description" content="Local chat for coding agents. No Docker. No account. No telemetry. Free and MIT licensed." />
<meta property="og:image" content="https://habiff.si/rume/brand/social-card.png" />
<meta property="og:url" content="https://habiff.si/rume" />
<meta name="twitter:card" content="summary_large_image" />
```

`habiff.si/rume` is the planned product URL. Replace the absolute URLs when the domain is live; do not publish those tags as live before then. Export `social-card.svg` to a 1200 × 630 PNG and host it at `/brand/social-card.png` when the domain is live; the repository stores SVG masters only.

### In code

```ts
import tokens from './brand/tokens.json'
const solar = tokens.color.accent.solar.$value   // "#FF8A3D"
const voidBg = tokens.color.base.void.$value     // "#06080D"
```

## Canonical values

- Void `#06080D` · Obsidian `#080C15` · Panel `#0C111B` · Glass `#0C111BB8`
- Bone `#F2F5FA` · Steel `#94A3B8` · Faint `#64748B`
- Solar `#FF8A3D` · Solar 300 `#FFB27A` · Ember `#F96B12`
- Live `#34D399` · Queued `#22D3EE` · Attention `#FBBF24` · Danger `#F87171` · Thread `#A78BFA`
- Display: Space Grotesk · Serif accent: Instrument Serif italic · Body: Geist · Mono: Geist Mono
- Family line: `Rume by habiff.si` · Descriptor: `Local chat for coding agents`

## Notes

- The SVG files are hand-authored and are the masters. The repository stores SVG only. Render raster files from the masters with the brand fonts when a platform needs PNG: marks at 512 × 512, lockups at 1320 × 360, share card at 1200 × 630 or 2400 × 1260. If a master changes, re-export from the updated SVG.
- The wordmark files use live text so they stay small and editable. Space Grotesk must be installed or loaded by the page for the exact wordmark shape; the fallback is a clean geometric sans. For print or a locked logo deck, outline the text in a design tool.
- `rume-mark.svg` and `rume-wordmark.svg` are made for dark surfaces. Use the `-light` files on paper or white. Use `rume-mark-mono.svg` (or a single bone `#F2F5FA` or ink `#0F172A` shape) when only one color is available.
- The Rume mark is one open doorway with a single warm light inside. Keep the open bottom and the one light; do not close the doorway or add more lights.
- `habiff.si/rume` is planned and is not live. The repository is live at [github.com/Habiff/relay](https://github.com/Habiff/relay) for now (the slug stays `relay` until it is renamed; GitHub redirects old links after a rename), with a GitLab mirror at [gitlab.com/vyva360-byte/habiff-relay](https://gitlab.com/vyva360-byte/habiff-relay).
- `family-entry.json` prepares Rume's place in the Habiff product list. It does not change `habiff.si` and does not claim that the main site already lists Rume.

## License

The Rume name, mark, and brand assets belong to Habiff. The product source code is MIT licensed. See the repository for the code license.
