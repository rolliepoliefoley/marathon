import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { z } from "zod";
import { getSettings } from "../store";
import type { AIProviderName } from "../types";

export interface JSONRequest<T extends z.ZodType> {
  name: string;
  schema: T;
  system: string;
  prompt: string;
  maxTokens?: number;
}

export interface AIProvider {
  name: AIProviderName;
  model: string;
  generateJSON<T extends z.ZodType>(req: JSONRequest<T>): Promise<z.infer<T>>;
}

function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const s = z.toJSONSchema(schema) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

function parseOrThrow<T extends z.ZodType>(schema: T, text: string): z.infer<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`Model returned invalid JSON: ${text.slice(0, 200)}`);
  }
  return schema.parse(raw);
}

class ClaudeProvider implements AIProvider {
  name = "claude" as const;
  private client = new Anthropic();
  constructor(public model: string) {}

  async generateJSON<T extends z.ZodType>(req: JSONRequest<T>): Promise<z.infer<T>> {
    // Streaming avoids HTTP timeouts on long PRDs; fallbacks: "default" reroutes a
    // safety-classifier decline to Anthropic's recommended fallback model.
    const stream = this.client.beta.messages.stream({
      model: this.model,
      max_tokens: req.maxTokens ?? 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "high", format: { type: "json_schema", schema: jsonSchemaOf(req.schema) } },
      system: req.system,
      messages: [{ role: "user", content: req.prompt }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new Error("The model declined this request.");
    if (msg.stop_reason === "max_tokens") throw new Error("The model ran out of output tokens; try a shorter document.");
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return parseOrThrow(req.schema, text);
  }
}

class OpenAIProvider implements AIProvider {
  name = "openai" as const;
  private client = new OpenAI();
  constructor(public model: string) {}

  async generateJSON<T extends z.ZodType>(req: JSONRequest<T>): Promise<z.infer<T>> {
    const res = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.prompt },
      ],
      response_format: { type: "json_schema", json_schema: { name: req.name, schema: jsonSchemaOf(req.schema), strict: true } },
    });
    const text = res.choices[0]?.message?.content ?? "";
    return parseOrThrow(req.schema, text);
  }
}

/** Returns null for the "demo" provider: callers then use their offline heuristics. */
export function getProvider(): AIProvider | null {
  const s = getSettings();
  if (s.aiProvider === "openai") return new OpenAIProvider(s.openaiModel);
  if (s.aiProvider === "claude") return new ClaudeProvider(s.claudeModel);
  return null;
}
