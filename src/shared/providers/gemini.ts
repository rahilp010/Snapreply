// src/shared/providers/gemini.ts
import { GenerateRequest, GenerateResponse, UserSettings } from '../types';
import { buildPrompt } from '../prompts';

export async function geminiGenerate(req: GenerateRequest, settings: UserSettings): Promise<GenerateResponse> {
  const apiKey = settings.apiKeys.gemini?.trim();
  if (!apiKey) {
    throw new Error('Google Gemini API Key is missing. Please add your API key in SnapReply Settings.');
  }

  const model = (settings.selectedModels.gemini || 'gemini-1.5-flash').trim().replace(/^models\//, '');
  const { systemPrompt, userPrompt } = buildPrompt(req);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: `${systemPrompt}\n\n---\n\n${userPrompt}` }],
        },
      ],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 2048,
      },
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const message = errorData?.error?.message || `Gemini API error (${response.status}): ${response.statusText}`;

    if (response.status === 400 && message.includes('API_KEY_INVALID')) {
      throw new Error('Invalid Gemini API Key. Please verify your key in Settings.');
    }
    throw new Error(message);
  }

  const data = await response.json();
  const blockReason = data?.promptFeedback?.blockReason;
  if (blockReason) {
    throw new Error(`Gemini blocked the request (${blockReason}). Try rephrasing.`);
  }

  const candidate = data?.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = parts
    .filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
    .map((p: { text: string }) => p.text)
    .join('')
    .trim();

  if (!text) {
    const finishReason = candidate?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      throw new Error('Gemini ran out of tokens before replying. Try a shorter input or switch model.');
    }
    if (finishReason && finishReason !== 'STOP') {
      throw new Error(`Gemini stopped early (${finishReason}). Please try again.`);
    }
    throw new Error('Received empty response from Gemini. Please try again.');
  }

  return {
    text,
    tokensUsed: data?.usageMetadata?.totalTokenCount,
    modelUsed: model,
  };
}
