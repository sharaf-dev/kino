# Runtime decisions

Use the installed Sites Vinext starter’s build integration to generate a Worker entry and Wrangler configuration. Its local tooling provides simulated D1 and R2 and a loopback-only sign-in identity. The Sites dispatch supplies the authenticated user ID in hosted requests. Compare this ID to a server-only designated accountant ID. Missing configuration denies access.

Use D1 conditional writes and batch operations to coordinate retries, revisions, and draft edits. The server loads trusted records and invokes the existing deterministic matching rules. Common help and meeting requests can be answered locally.

On 5 December 2026 NVIDIA listed Nemotron 3.5 Lightning as an available free text endpoint with function calling and structured output. Its public model list returned `nvidia/nemotron-3.5-lightning-30b-a3b`. NVIDIA marked its DeepSeek V4.1 Flash free endpoint deprecated. NVIDIA also listed Nemotron 3.5 Super as a free endpoint with the same text and tool interface. The two explicitly selected models use direct server-side Chat Completions. [Super endpoint](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b/build) [Nemotron availability](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/build) · [DeepSeek status](https://build.nvidia.com/deepseek-ai/deepseek-v4.1-flash/build) · [API reference](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/apireference)

The runtime uses [Cloudflare D1](https://developers.cloudflare.com/d1/worker-api/d1-database/) and [Sites data connections](https://learn.chatgpt.com/docs/sites/data-and-connections).

NVIDIA listed Inkling 2 Small as an available free endpoint on 5 December 2026. Its API supports native tool calls, JSON Schema and a top-level reasoning effort setting. The assistant uses low effort for interactive reviews and chat. [Inkling 2 Small](https://build.nvidia.com/thinkingmachines/inkling-2-small) · [NVIDIA API reference](https://build.nvidia.com/thinkingmachines/inkling-2-small/apireference)
