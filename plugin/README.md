# Muse

Personal clothing storefront skills for taste, saves, dismissals, and closet notes. Purchases stay on retailer sites.

This directory is the whole plugin. Published, these files sit at the repository root of [myachhadia/muse-plugin](https://github.com/myachhadia/muse-plugin), not inside a `plugin/` folder. The private Muse repo keeps the rack, catalog, photos, and server.

## PLACEHOLDER

PLACEHOLDER: `.mcp.json` and `mcp.json` point at `https://muse-mcp-placeholder.workers.dev/mcp`. That is a fake `workers.dev` URL, not a deployed Worker. Replace both files with the real `/mcp` URL after the Worker is deployed. Do not commit a token or key.

The two MCP files are the same JSON. `.mcp.json` is the filename this package publishes for Open Plugins clients. `mcp.json` is the Agent Plugins 1.0.0 and Cursor template location. Both use the closed Agent Plugins shape: `$schema`, `mcpServers`, and a `streamable-http` URL.

## Layout

```text
plugin.json                 Agent Plugins manifest
.cursor-plugin/plugin.json  Cursor plugin manifest
.mcp.json                   remote MCP URL (PLACEHOLDER)
mcp.json                    same remote MCP URL (PLACEHOLDER)
skills/*/SKILL.md           curate, log a decision, plan an outfit
agents/muse.md              storefront agent
PRIVACY.md                  what is stored, and what is not
```

## Skills

| Skill | Use when |
| --- | --- |
| `curate-storefront` | Read or replace the taste summary, edit brands or styles, review the storefront, or save an item the person added. |
| `log-decision` | Record why they saved or dismissed something. |
| `plan-outfit` | Plan from closet items they added, or record a purchase approval note. |

v1 items are user-added: `url`, `title`, and optional `price` and `image_url`. A missing price stays unknown. The image URL is one they pasted. Nothing here fetches a retailer photo.

## Tools

`get_taste_summary`, `update_taste_summary`, `list_brands`, `add_brand`, `remove_brand`, `list_styles`, `add_style`, `remove_style`, `get_storefront`, `save_item`, `dismiss_item`, `list_saved`, `record_purchase`, `add_closet_item`, `list_closet_items`.

`record_purchase` records approval only. It never places an order or takes payment. See [PRIVACY.md](PRIVACY.md).

## Install

Point an Agent Plugins client at this directory. It reads `plugin.json`, `skills/`, and `mcp.json`.

In Cursor, this directory is a single plugin: `.cursor-plugin/plugin.json`, `skills/`, `agents/muse.md`, and `mcp.json`. There is no marketplace manifest because the published repo contains one plugin at the root.
