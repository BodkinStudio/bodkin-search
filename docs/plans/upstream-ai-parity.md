# Bringing over upstream OpenSEO's AI features

**Status:** proposed · **Compared:** 2026-10-30, our `main` (`3771953`) against `every-app/open-seo` `upstream/main` (`beca5c1`, v0.1.21) · **Fork point:** `c469a48` (2026-08-23)

## Why

Upstream has shipped 432 commits since we forked, and about 110 of them are AI- or agent-related. Some fix bugs we still have, including one that probably breaks Prompt Explorer's Gemini column today. Others are whole features we lack: AI Visibility prompt tracking and agent-written Reports. This plan lists what to bring over, in what order, and what to leave behind.

## What we have that upstream doesn't

Port around these, never over them:

- **Growth Plan AI.** Briefs, assessments and investigation decisions, the weekly and monthly review workflows, monthly reports, and the `growth_*` MCP tools.
- **Onboarding chat agent.** Upstream deleted its onboarding chat and replaced it with a form-based project setup (`websiteResearch.ts`).
- **SAM as a core surface.** It includes Growth, measurement, YouTube and LinkedIn tools, and handoffs from Growth investigations and competitor research. Upstream has hidden SAM and pushes "connect your own agent" instead, so expect their SAM code to drift or disappear.
- **Prompt Explorer saved snapshots and comparison.**
- **Client workspaces.** Per-tool capabilities (`MCP_TOOL_CAPABILITIES`), `server-function-policy.json`, payer-org billing, and Viewer invites for clients.
- **Journey analytics, Clarity, Google Ads, LinkedIn and YouTube.**

## Rules for every port

- **Port from a snapshot, never cherry-pick.** Upstream commits mix in the shadcn UI port and onboarding changes; #740 alone touches 217 files. Record the upstream sha each port was taken from.
- **Rewrite UI in daisyUI.** Upstream's client is now shadcn on Base UI, so we reuse logic, queries and `src/shared` code, but not JSX.
- **Every new MCP tool goes into `MCP_TOOL_CAPABILITIES`.** Unlisted tools are refused in client-workspace mode. Tagging a paid tool `read` would open it to the service API key.
- **Every new server function goes into `server-function-policy.json`.**
- **Billing goes through `src/server/billing/subscription.ts` only:** `assertUsageCreditsAvailable`, `checkUsageCreditsDepleted`, `trackUsageCreditSpend` and the DataForSEO `meter()`. Upstream calls Autumn directly and gates on `isHostedServerAuthMode()`. On our live instance (hosted auth, metering disabled) that would call Autumn and charge the client workspace instead of its payer.
- **Schema.**
  - New migrations go in `drizzle/` and `drizzle-pg/`, generated on our side and not copied from upstream's `drizzle/sqlite` and `drizzle/pg`.
  - Rehearse each one on a copy of the live D1 database before deploying.
  - No relational data in text columns. For example, skip `projects.ai_research_keywords`.
- **Keep model choice per feature.** Growth writers and onboarding read the shared default model. Taking upstream's `openrouter.ts` wholesale would quietly move Growth's `temperature: 0` structured calls onto a max-reasoning model.

## Phase 0: quick fixes (each S, ship this week)

| #   | Fix                                                                                                                                                                                                                                                                                   | Upstream              | Where                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------ |
| 0.1 | Switch Prompt Explorer's Gemini model from `gemini-2.5-pro` to `gemini-3.5-flash`. Upstream verified that 2.5-pro now fails every call with `rate_limit_exceeded`. Also move ChatGPT and Claude to current models, and bump `systemPromptV`.                                          | #1092, #773 (interim) | `ai-search/services/promptExplorer.ts`, `lib/dataforseo/ai.ts`                             |
| 0.2 | `run_site_audit` returns text with no structured content when audit capacity is reached. Its output schema requires `auditId`, so the SDK raises `-32602`. Also handle `AUDIT_ALREADY_RUNNING`, and add upstream's meta-only response test, which catches this pattern in every tool. | #449                  | `mcp/tools/site-audit-tools.ts`                                                            |
| 0.3 | Stop SAM's chat recovery from re-running turns that ran out of memory. Upstream measured about $160/day in unbilled spend from this.                                                                                                                                                  | #569                  | `sam/SamChatAgent.ts`                                                                      |
| 0.4 | Throttle chat store updates (React error #185).                                                                                                                                                                                                                                       | #522                  | `SamConversation.tsx`, `OnboardingChatConversation.tsx`                                    |
| 0.5 | Release retained source strings after scraping.                                                                                                                                                                                                                                       | #593 (scrape part)    | `scrape.ts`                                                                                |
| 0.6 | Retry `www.` when a bare domain is blocked or has a www-only certificate.                                                                                                                                                                                                             | #907                  | site reader used by SAM, onboarding and Growth                                             |
| 0.7 | Retry structured output on invalid JSON within a shared deadline.                                                                                                                                                                                                                     | #971                  | `GrowthAiBriefService`, `GrowthAssessmentGenerationService`, `GrowthAssessmentBriefWriter` |
| 0.8 | Fix the sign-in callback URL from MCP connect flows.                                                                                                                                                                                                                                  | #680                  | `_auth.sign-in.tsx`, `_auth.sign-up.tsx`                                                   |
| 0.9 | Add an "Open app" fallback on the consent page for `claude://` redirects.                                                                                                                                                                                                             | #1060                 | `_authenticated.oauth-consent.tsx`                                                         |

## Phase 1: MCP reliability and performance

1. **Lazy-load the MCP stack, and refuse `subscriptions/listen`** (S; #911, #548). `src/server.ts`, `oauth-provider.ts`, `api-key-auth.ts` and `SamChatAgent.ts` all import the MCP stack eagerly. That is upstream's diagnosis of "Script startup exceeded CPU time limit", the deploy failure we keep hitting. Add the bundle-plugin denylist so the eager import can't come back, and cover our growth, YouTube and LinkedIn tool modules too. Refusing subscriptions stops idle SSE streams from pinning isolates.
2. **Cache the JSON Schema conversion per isolate** (S; #1039). Upstream measured it at about 70% of MCP allocations, and we register about 70 tools to their fewer.
3. **Loose output schemas plus a contract test** (M; #638). Cover our own growth, YouTube and LinkedIn tools as well. Clients that cached the old closed schemas can reject added fields, such as whoami's new `usageMetered`.
4. **Text budget and tables for agents that read only text** (M; #559, #625). This includes trimming the 12-month trend from `research_keywords` rows and adding Search Console filters.
5. **Open-world annotations** on DataForSEO and Google reads (S; #789, #790), including our own tools.
6. **`UPSTREAM_UNAVAILABLE` agent message** (S; #899). Also borrow the "treat website text as untrusted evidence" clause for the server instructions.

## Phase 2: MCP auth

1. **OAuth provider 0.10 → 1.x with rolling refresh** (M; #1013). Today active users are signed out every 30 days. Set `allowPrivateUseRedirectUris: true`, or `claude://` redirects break.
2. **"Reconnect" message when a grant is gone** (S; #1000). Depends on 2.1.
3. **Connected agents list and revoke** (M; from #1019). **Do not bind credentials to one organization.** In our model, credentials belong to the user and each call is authorised against the workspace of the project it names. Binding would limit an agency user's agent to one client.

## Phase 3: Prompt Explorer catch-up and its MCP tool

1. **Resolve model names from DataForSEO's free model list,** force web search for Claude, and make one paid retry when a model answers without searching (M; #773). Upstream replaced the DataForSEO SDK (#532), so add a small GET helper on our `dataforseo/core.ts` `http()`.
2. **Supported countries per model** (M; #780). Port the server code and country table; rewrite the form in daisyUI. Keep our snapshots.
3. **`explore_prompt` MCP tool** (S). Both AI Visibility skills need it.

## Phase 4: agent-written Reports

These are self-contained HTML reports that an agent writes and saves per project. They are the **narrative deliverable on top of the Growth Plan, not a second plan**.

1. **Storage, tools and member viewer** (M).
   - Add the `reports` table, `ReportService`, the `save_report`, `list_reports`, `get_report` and `delete_report` tools, the client label, and `/r/$reportId`.
   - Copy `src/shared/report-sandbox.ts` exactly. Its CSP `sandbox` and iframe without `allow-same-origin` mean report HTML can't run script or read app cookies.
   - **Change the access check:** look up the project's organisation and call `requireWorkspaceMembership(…, "read")`. Upstream checks the session's organisation, which would 404 for agency members viewing another client's workspace.
   - Port `isDocumentRoute` for the post-sign-in redirect.
2. **daisyUI list, viewer and print** (S–M). Place them under Growth, beside monthly reports.
3. **`seo-report` skill** (S). It reads `growth_get_plan`, `growth_get_monthly_summary` and `growth_get_measurements` and cites plan actions. Recommendations that should become work go through `growth_create_action`, not report prose. Repoint our research skills from "save HTML locally" to this skill, then adapt the seo-audit rewrite (#647).
4. **Report templates** (S). Per-client briefs for audience, sections and tone, listed in project context.
5. **Public share links**, only if wanted (M; #650). Off by default behind `REPORT_SHARING_ENABLED`, admin-only, and revoked when a project moves workspace. Check whether `/s/*` needs a Cloudflare Access bypass. This decides the open "client share route" question that Viewer invites currently cover.
6. Later: optionally add a nullable `reports.growth_report_id` link, and serve reports from a separate hostname such as `reports.<domain>` so safety doesn't depend on the CSP header alone.

## Phase 5: AI Visibility (prompt tracking)

This is the largest gap: about 6,000 server lines and 5,700 client lines upstream. It tracks a set of prompts across ChatGPT, Gemini, Google AI Overview, Claude and Perplexity on a schedule. It measures brand and competitor mentions, citations, first-mention position and trend. Upstream ships 15 MCP tools and 2 skills with it. We have the building blocks: `lib/dataforseo/ai.ts` (LLM Responses for all four models), `mentionsSearch`, `project_competitors`, OpenRouter, the `*/5` cron and `pgStep`.

1. **Six tables** (`ai_trackers`, `ai_prompts`, `ai_runs`, `ai_observations`, `ai_sources`, `ai_matches`) in both dialects, with parity-test exports (S). Batch run inserts with `runBatch.ts` to stay within D1's parameter limit.
2. **Shared types and helpers** (S–M): `shared/ai-visibility.ts`, Zod schemas, pricing, `creditsForProviderUsd`, `startWorkflow`.
3. **Tracker editing, matching, results, sources, trend and answers** (L), tested against real SQL fixtures.
4. **Collection** (L).
   - Build the DataForSEO tracking client and charge through `meter()` when the task is posted.
   - Add `AiVisibilityWorkflow` with up to 3 attempts per answer, filling in late answers, and one active run per tracker.
   - Add scheduled runs on the `*/5` tick and 13-month retention.
   - Add the Workflow binding in both `wrangler.jsonc` and `alchemy.run.ts`.
   - **Skip upstream's Autumn hold/settle billing.**
5. **MCP tools** (M): the 12 that don't depend on website setup, each in `MCP_TOOL_CAPABILITIES`. Optionally give SAM the tools too.
6. **Prompt Research and AI prompt suggestions** over OpenRouter (M). Seed research keywords from tracker topics and saved keywords, not a text column.
7. **daisyUI client** (L): tracking page with prompts, competitors and citations tabs, prompt history, Prompt Research, tracker editor and cost review. Gate it on the OpenRouter key using the existing `useSamAccess`.
8. **Skills** (S): `ai-visibility-audit` and `ai-prompt-research`, adapted through `create-repo-skill`.
9. **Optional:** let AI Visibility findings feed Growth Plan evidence, so a drop in AI mentions can open an investigation.

## Phase 6: dependency upgrade, then SAM hardening

Do this as its own PR, because it touches SAM.

1. Upgrade the MCP SDK to 2.3.1 / 1.32.1 with `maxToolInputElements: 20_000` (#1095, a security advisory fix). Also upgrade `agents` 0.20 → 0.28 and `@cloudflare/think` 0.15 → 0.19 (M).
2. **SAM turn bounds** (L; #571): compaction, a mid-turn context guard and tool-output truncation. Also charge per step: today a killed turn is never billed.
3. **SAM turn telemetry** (M; #573). Keep customer content out of PostHog.
4. Only then consider upstream's SAM model change (#499, GPT-5.6 Luna at max reasoning). If adopted, give SAM its own model builder and keep Growth and onboarding where they are. Upstream's own notes tie its memory problems to that model.

## Phase 7: smaller tools and skills

- `remove_saved_keywords`, `list_site_audits` and `delete_site_audit`, plus project-context removal ops (S; #646). The services already exist.
- `list/set_search_console_site` and the GA4 equivalents (S–M; #1031), using our `configure` capability.
- `search_serp_locations` (S–M).
- `submit_indexnow_urls` (M), if we want Bing indexing for client sites.
- `pin_rank_tracking_keywords` (M), with the rank-tracking UI.
- A Bodkin Search setup skill served as `agent-setup.txt` and offered on `/ai`. Add the `list_projects` empty-state hint.
- Internal skills: `observability-triage` with its CPU and heap profiling recipe (useful for the startup-CPU problem); optionally `review-brief` and `review-simplify`.

## Not porting

| Upstream                                                                                                                                     | Why not                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Binding credentials to one organization (#1019)                                                                                              | Breaks agency users working across client workspaces.                                            |
| Hiding or beta-gating SAM (#634, #795)                                                                                                       | SAM is core to Growth for us.                                                                    |
| Removing the onboarding chat and the website-research setup (`complete_ai_research_setup`, `websiteResearch.ts`)                             | Different onboarding direction. It also turns on paid weekly tracking automatically.             |
| Autumn hold/settle billing (#1098) and autumn-js ^1.3                                                                                        | We don't meter live. If metering is turned on, charge when the task is posted through `meter()`. |
| Trial credits, out-of-credits UI, Loops drip and `mcpConnected` (#788, #810, #981)                                                           | No metering, no drip. Our whoami already explains unmetered usage.                               |
| Upstream's whoami rewrite                                                                                                                    | Ours reports `usageMetered`; theirs is a write tool (`readOnlyHint: false`).                     |
| Add to ChatGPT / Add to Claude buttons (#996, #1012)                                                                                         | They point at OpenSEO's own directory listings. Revisit if we publish ours.                      |
| MCP Apps widgets (#1017)                                                                                                                     | About 1,750 lines of shadcn UI for a visual extra. Revisit after Phase 1.                        |
| Every App gateway and MiniMax fallback, `projects.ai_research_keywords`, removing Brand Lookup from navigation, Product Hunt and web content | Not relevant to us, or against our data rules.                                                   |

## Decisions needed

1. **AI Visibility:** build the whole of Phase 5, or stop after Phase 3 (Prompt Explorer plus `explore_prompt`)? It's the biggest piece of work and adds a recurring DataForSEO cost per tracked prompt.
2. **Public report links:** ship Phase 4.5, or keep Viewer invites as the only way clients see reports?
3. **SAM's model:** stay on MiniMax M3, or evaluate GPT-5.6 Luna after Phase 6?

## Suggested order

Phase 0 → 1 → 2 → 3 → 4 (1–4) → 6 → 5 → 7, with Phase 7 tools slotted in wherever there's room. Phases 0–2 are mostly small and fix things users hit today. Phase 6 goes before Phase 5 so that AI Visibility's MCP tools are built on the upgraded SDK.
