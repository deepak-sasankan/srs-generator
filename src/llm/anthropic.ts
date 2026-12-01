/**
 * Optional Claude provider. The core engine never needs it; it is used only for the "send to the
 * agent for rewriting" action on a selected passage. Set ANTHROPIC_API_KEY to enable it.
 */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class AnthropicProvider {
  constructor(private apiKey: string, private model = "claude-sonnet-5-5", private fetchImpl: FetchLike = fetch as unknown as FetchLike) {}

  async rewrite(passage: string, instruction: string): Promise<string> {
    const res = await this.fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: this.model, max_tokens: 600,
        system: "You edit passages of a Software Requirements Specification. Keep every requirement testable, use 'shall', keep requirement IDs, and return only the rewritten passage.",
        messages: [{ role: "user", content: `Passage:\n${passage}\n\nInstruction: ${instruction}` }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API returned HTTP ${res.status}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
    if (!text) throw new Error("Anthropic API returned no text");
    return text;
  }
}

export function providerFromEnv(env = process.env): AnthropicProvider | undefined {
  return env.ANTHROPIC_API_KEY ? new AnthropicProvider(env.ANTHROPIC_API_KEY, env.SRS_MODEL || undefined) : undefined;
}
