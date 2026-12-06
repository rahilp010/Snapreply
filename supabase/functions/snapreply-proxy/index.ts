// supabase/functions/snapreply-proxy/index.ts
// Deploy with: supabase functions deploy snapreply-proxy --no-verify-jwt
// Set secret:  supabase secrets set PAYLOAD_SECRET="your-strong-secret"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function decryptEnvelope(env: { iv: string; data: string }, secret: string) {
  const key = await deriveKey(secret);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(env.iv) as BufferSource },
    key,
    fromBase64(env.data) as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

async function encryptEnvelope(payload: unknown, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(secret);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(payload))
  );
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(cipher)) };
}

// @ts-expect-error Deno global in Supabase Edge Functions
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    // @ts-expect-error Deno.env in Supabase Edge Functions
    const secret = Deno.env.get('PAYLOAD_SECRET') || '';
    if (!secret) {
      return new Response(JSON.stringify({ error: 'PAYLOAD_SECRET not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const envelope = await req.json();
    const { provider, req: genReq, model, apiKey, customEndpoint } = await decryptEnvelope(
      envelope,
      secret
    );

    const promptText = `Context:\n${genReq.selectedText}\n${
      genReq.userIntent ? `\nUser intent: ${genReq.userIntent}` : ''
    }`;

    let text = '';
    if (provider === 'gemini') {
      const targetModel = (model || 'gemini-1.5-flash').replace(/^models\//, '');
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
            generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || 'Gemini proxy error');
      const parts = data?.candidates?.[0]?.content?.parts || [];
      text = parts
        .filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
        .map((p: { text: string }) => p.text)
        .join('')
        .trim();
    } else {
      const endpoint =
        provider === 'nararouter'
          ? 'https://router.bynara.id/v1/chat/completions'
          : provider === 'custom'
          ? `${(customEndpoint || 'http://localhost:11434/v1').replace(/\/$/, '')}/chat/completions`
          : 'https://api.openai.com/v1/chat/completions';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: model || (provider === 'nararouter' ? 'auto/bynara' : 'gpt-4o-mini'),
          messages: [{ role: 'user', content: promptText }],
          temperature: 0.7,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || 'Provider proxy error');
      text = data?.choices?.[0]?.message?.content?.trim() || '';
    }

    const encrypted = await encryptEnvelope({ text, modelUsed: model }, secret);
    return new Response(JSON.stringify(encrypted), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
