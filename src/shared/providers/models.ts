// src/shared/providers/models.ts
import { ProviderType, UserSettings } from '../types';

export interface ModelOption {
  id: string;
  label: string;
}

export const PROVIDER_PRESET_MODELS: Record<Exclude<ProviderType, 'mock' | 'snapy'>, ModelOption[]> = {
  nararouter: [
    { id: 'auto/bynara', label: 'auto/bynara (Smart Auto-Routing - Recommended)' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'gpt-4o-mini (Fast, cost-effective - Recommended)' },
    { id: 'gpt-4o', label: 'gpt-4o (Most intelligent)' },
    { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini (Fast & modern)' },
    { id: 'gpt-4.1', label: 'gpt-4.1 (High capability)' },
    { id: 'o4-mini', label: 'o4-mini (Reasoning)' },
    { id: 'gpt-3.5-turbo', label: 'gpt-3.5-turbo (Legacy)' },
  ],
  gemini: [
    { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Latest & fast - Recommended)' },
    { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Advanced reasoning)' },
    { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash (Fast multimodal)' },
    { id: 'gemini-2.0-flash-lite', label: 'gemini-2.0-flash-lite (Ultra lightweight)' },
    { id: 'gemini-1.5-flash', label: 'gemini-1.5-flash (Classic fast)' },
    { id: 'gemini-1.5-pro', label: 'gemini-1.5-pro (Classic pro)' },
  ],
  anthropic: [
    { id: 'claude-3-5-haiku-20241022', label: 'claude-3-5-haiku (Lightning fast - Recommended)' },
    { id: 'claude-3-5-sonnet-20241022', label: 'claude-3-5-sonnet (Highest nuance)' },
    { id: 'claude-3-7-sonnet-20250219', label: 'claude-3-7-sonnet (Extended thinking)' },
    { id: 'claude-sonnet-4-20250514', label: 'claude-sonnet-4 (Latest generation)' },
  ],
  custom: [
    { id: 'llama3:latest', label: 'llama3:latest (Ollama default)' },
    { id: 'llama3.2', label: 'llama3.2' },
    { id: 'qwen2.5:7b', label: 'qwen2.5:7b' },
    { id: 'mistral', label: 'mistral' },
  ],
};

export function getDefaultModelForProvider(provider: ProviderType): string {
  switch (provider) {
    case 'nararouter':
      return 'auto/bynara';
    case 'openai':
      return 'gpt-4o-mini';
    case 'gemini':
      return 'gemini-1.5-flash';
    case 'anthropic':
      return 'claude-3-5-haiku-20241022';
    case 'custom':
      return 'llama3:latest';
    case 'snapy':
    case 'mock':
    default:
      return '';
  }
}

/**
 * Fetches live models available for the user's configured API key / endpoint.
 */
export async function fetchAvailableModels(
  provider: ProviderType,
  settings: UserSettings
): Promise<ModelOption[]> {
  if (provider === 'mock') return [];

  if (provider === 'gemini') {
    const apiKey = settings.apiKeys.gemini?.trim();
    if (!apiKey) {
      throw new Error('Enter your Gemini API key first to fetch available models.');
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Failed to fetch Gemini models (${res.status})`);
    }

    const data = await res.json();
    const models = (data?.models || []) as Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;

    const filtered = models
      .filter(
        (m) =>
          m.name &&
          (!m.supportedGenerationMethods ||
            m.supportedGenerationMethods.includes('generateContent'))
      )
      .map((m) => {
        const id = m.name!.replace(/^models\//, '');
        return {
          id,
          label: m.displayName && m.displayName !== id ? `${id} (${m.displayName})` : id,
        };
      });

    if (filtered.length === 0) {
      throw new Error('No generateContent models returned for this Gemini API key.');
    }
    return filtered;
  }

  if (provider === 'openai') {
    const apiKey = settings.apiKeys.openai?.trim();
    if (!apiKey) {
      throw new Error('Enter your OpenAI API key first to fetch available models.');
    }

    const res = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Failed to fetch OpenAI models (${res.status})`);
    }

    const data = await res.json();
    const models = ((data?.data || []) as Array<{ id?: string }>)
      .map((m) => m.id || '')
      .filter((id) => /^(gpt-|o1|o3|o4|chatgpt-)/.test(id))
      .sort()
      .map((id) => ({ id, label: id }));

    if (models.length === 0) {
      throw new Error('No compatible chat models found for this OpenAI API key.');
    }
    return models;
  }

  if (provider === 'anthropic') {
    const apiKey = settings.apiKeys.anthropic?.trim();
    if (!apiKey) {
      throw new Error('Enter your Anthropic API key first to fetch available models.');
    }

    const res = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'dangerously-allow-browser': 'true',
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Failed to fetch Claude models (${res.status})`);
    }

    const data = await res.json();
    const models = ((data?.data || []) as Array<{ id?: string; display_name?: string }>)
      .filter((m) => m.id)
      .map((m) => ({
        id: m.id!,
        label: m.display_name ? `${m.id} (${m.display_name})` : m.id!,
      }));

    if (models.length === 0) {
      throw new Error('No Claude models returned for this API key.');
    }
    return models;
  }

  if (provider === 'nararouter') {
    const apiKey = settings.apiKeys.nararouter?.trim() || settings.apiKeys.custom?.trim();
    if (!apiKey) {
      throw new Error('Enter your NaraRouter API key first to fetch available models.');
    }

    const res = await fetch('https://router.bynara.id/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Failed to fetch NaraRouter models (${res.status})`);
    }

    const data = await res.json();
    const models = ((data?.data || []) as Array<{ id?: string }>)
      .filter((m) => m.id)
      .map((m) => ({ id: m.id!, label: m.id! }));

    if (models.length === 0) {
      return PROVIDER_PRESET_MODELS.nararouter;
    }
    return models;
  }

  // Custom / Local OpenAI-compatible server
  const endpoint = settings.customEndpoint?.trim() || 'http://localhost:11434/v1';
  const apiKey = settings.apiKeys.custom?.trim();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const res = await fetch(`${endpoint.replace(/\/$/, '')}/models`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to fetch models from server (${res.status})`);
  }

  const data = await res.json();
  const models = ((data?.data || []) as Array<{ id?: string }>)
    .filter((m) => m.id)
    .map((m) => ({ id: m.id!, label: m.id! }));

  if (models.length === 0) {
    throw new Error('Server returned an empty model list.');
  }
  return models;
}
