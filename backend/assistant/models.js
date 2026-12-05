const defaultModel = "thinkingmachines/inkling-2-small";
const inklingRunBudgetMs = 180_000;
const legacyWorkspaceLeaseMs = 60_000;
const nemotron = {
  options: { chat_template_kwargs: { enable_thinking: false } },
  workspaceLeaseMs: legacyWorkspaceLeaseMs,
  providerTimeoutMs: 90_000,
};
const models = new Map([
  [defaultModel, {
    options: { reasoning_effort: "low" },
    workspaceLeaseMs: inklingRunBudgetMs,
    providerTimeoutMs: inklingRunBudgetMs,
  }],
  ["nvidia/nemotron-3.5-lightning-30b-a3b", nemotron],
  ["nvidia/nemotron-3.5-super-vl-120b-a12b", nemotron],
]);

export function modelSettings(configured) {
  if (configured != null && typeof configured !== "string") return null;
  const model = configured?.trim() || defaultModel;
  const settings = models.get(model);
  return settings ? { model, ...settings } : null;
}

export function workspaceRunLeaseMs(configured) {
  return modelSettings(configured)?.workspaceLeaseMs ?? legacyWorkspaceLeaseMs;
}
