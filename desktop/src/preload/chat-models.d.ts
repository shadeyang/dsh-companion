export type ModelRoute = { provider: string; model: string };
export type ChatModel = ModelRoute & { name: string; providerName: string };
export interface ModelState {
  models: ChatModel[];
  selected: ModelRoute | null;
  source?: "desktop" | "standalone";
  partial?: boolean;
  busy?: boolean;
  error?: boolean;
}
export interface ModelAPI {
  chatModels: (action?: "refresh" | ModelRoute) => Promise<ModelState>;
  onChatModels: (handler: (state: ModelState) => void) => () => void;
}
