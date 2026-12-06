// src/shared/providers/index.ts
import { GenerateRequest, GenerateResponse, UserSettings, ProviderType } from '../types';
import { isSnapyProvider } from '../storage';
import {
  getAuthSession,
  getSupabaseDailyTrialStatus,
  incrementSupabaseDailyTrialCount,
  isSupabaseConfigured,
} from '../supabase';
import {
  isEncryptedProxyConfigured,
  getEncryptedProxyUrl,
  encryptNetworkPayload,
  decryptNetworkPayload,
} from '../crypto';
import { mockGenerate } from './mock';
import { nararouterGenerate } from './nararouter';
import { openAIGenerate } from './openai';
import { geminiGenerate } from './gemini';
import { anthropicGenerate } from './anthropic';
import { customGenerate } from './custom';

export async function generateContent(
  req: GenerateRequest,
  settings: UserSettings,
  options?: { skipTrialCount?: boolean }
): Promise<GenerateResponse> {
  const provider = settings.provider || 'snapy';
  const isSnapy = isSnapyProvider(provider);

  // Enforce 5/day trial limit ONLY for Snapy AI via Supabase Auth + Database
  if (isSnapy && !options?.skipTrialCount) {
    const configured = await isSupabaseConfigured();
    if (!configured) {
      throw new Error(
        'Snapy AI free trial is not configured in this build. Please add your own API key in Settings.'
      );
    }

    const session = await getAuthSession();
    if (!session) {
      throw new Error(
        'Please sign in to use Snapy AI free trial (5 messages/day).'
      );
    }

    const trial = await getSupabaseDailyTrialStatus();
    if (trial?.isBlocked) {
      throw new Error(
        `Daily Snapy AI trial limit reached (${trial.limit}/${trial.limit} used today). Add your own API key in Settings for unlimited replies.`
      );
    }
  }

  let response: GenerateResponse;

  // If encrypted proxy is configured in .env, encrypt both request payload and response with AES-GCM
  if (isEncryptedProxyConfigured() && !isSnapy) {
    const envelope = await encryptNetworkPayload({
      provider,
      req,
      model:
        provider === 'custom'
          ? settings.customModel
          : settings.selectedModels?.[provider as keyof UserSettings['selectedModels']],
      apiKey: settings.apiKeys?.[provider as keyof UserSettings['apiKeys']],
      customEndpoint: settings.customEndpoint,
    });

    const proxyRes = await fetch(getEncryptedProxyUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
    });

    if (!proxyRes.ok) {
      const errData = await proxyRes.json().catch(() => ({}));
      throw new Error(errData?.error || `Encrypted proxy error (${proxyRes.status})`);
    }

    const encryptedRes = (await proxyRes.json()) as { iv: string; data: string };
    response = await decryptNetworkPayload<GenerateResponse>(encryptedRes);
  } else {
    switch (provider) {
      case 'nararouter':
        response = await nararouterGenerate(req, settings);
        break;
      case 'openai':
        response = await openAIGenerate(req, settings);
        break;
      case 'gemini':
        response = await geminiGenerate(req, settings);
        break;
      case 'anthropic':
        response = await anthropicGenerate(req, settings);
        break;
      case 'custom':
        response = await customGenerate(req, settings);
        break;
      case 'snapy':
      case 'mock':
      default:
        response = await mockGenerate(req);
        break;
    }
  }

  if (isSnapy && !options?.skipTrialCount) {
    await incrementSupabaseDailyTrialCount();
  }

  return response;
}

/**
 * Validates connection to the selected provider with a minimal test ping
 */
export async function testProviderConnection(
  provider: ProviderType,
  settings: UserSettings
): Promise<{ success: boolean; message: string; model?: string }> {
  try {
    const testReq: GenerateRequest = {
      action: 'reply',
      selectedText: 'Hello! This is a test connection from SnapReply.',
      tone: 'friendly',
      length: 'short',
    };

    const tempSettings: UserSettings = {
      ...settings,
      provider,
    };

    const res = await generateContent(testReq, tempSettings, { skipTrialCount: true });
    return {
      success: true,
      message: 'Connection successful! Provider responded cleanly.',
      model: res.modelUsed,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      message,
    };
  }
}
