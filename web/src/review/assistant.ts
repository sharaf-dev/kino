export type AssistantMode = "chat" | "review";
export type AssistantDraftItem = { id: string; text: string };

export type AssistantPrivacy = { local: true } | {
  local: false;
  provider: string;
  model: string;
  requests: { messages: { role: string; content: string }[] }[];
};

export type AssistantMessage = {
  id: string;
  role: "user" | "assistant";
  mode: AssistantMode;
  content: string;
  transactionIds?: string[];
  documentIds?: string[];
  draftItems?: AssistantDraftItem[];
  privacy?: AssistantPrivacy;
};

export type AssistantThread = {
  revision: number;
  evidenceKey: string;
  messages: AssistantMessage[];
  earlierMessages: AssistantMessage[];
};

export type AssistantRunInput = {
  mode: AssistantMode;
  requestId: string;
  expectedRevision: number;
  question?: string;
};

export type AssistantAnswer = {
  answer: string;
  transactionIds: string[];
  documentIds: string[];
  draftItems: AssistantDraftItem[];
  privacy: AssistantPrivacy;
};
