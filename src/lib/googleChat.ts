import type {
  GoogleChatMember,
  GoogleChatMessage,
  GoogleChatSpace,
} from '../types/app';

export class GoogleChatApiError extends Error {
  status: number;
  isChatAppNotConfigured: boolean;
  isChatTurnedOff: boolean;
  isUnauthorized: boolean;
  isForbidden: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GoogleChatApiError';
    this.status = status;
    const lower = message.toLowerCase();
    this.isChatAppNotConfigured =
      status === 404 &&
      (lower.includes('google chat app not found') ||
        lower.includes('configure the app'));
    this.isChatTurnedOff =
      lower.includes('google chat is turned off') ||
      lower.includes('turn on google chat') ||
      lower.includes('chat is disabled');
    this.isUnauthorized = status === 401;
    this.isForbidden = status === 403;
  }
}

async function parseErrorResponse(res: Response): Promise<never> {
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
    message?: string;
  };
  const message =
    (typeof data.error === 'object' ? data.error?.message : data.error) ||
    data.message ||
    `Google Chat request failed (${res.status})`;
  throw new GoogleChatApiError(message, res.status);
}

export async function fetchChatSpaces(
  accessToken: string
): Promise<GoogleChatSpace[]> {
  const res = await fetch('/api/chat/spaces', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  const data = (await res.json()) as { spaces?: GoogleChatSpace[] };
  return Array.isArray(data.spaces) ? data.spaces : [];
}

export async function fetchChatMessages(
  accessToken: string,
  spaceName: string
): Promise<GoogleChatMessage[]> {
  const res = await fetch(
    `/api/chat/messages?space=${encodeURIComponent(spaceName)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  const data = (await res.json()) as { messages?: GoogleChatMessage[] };
  const list = Array.isArray(data.messages) ? data.messages : [];
  return [...list].reverse();
}

export async function fetchChatMembers(
  accessToken: string,
  spaceName: string
): Promise<GoogleChatMember[]> {
  const res = await fetch(
    `/api/chat/members?space=${encodeURIComponent(spaceName)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  const data = (await res.json()) as { memberships?: GoogleChatMember[] };
  return Array.isArray(data.memberships) ? data.memberships : [];
}

export async function sendChatMessage(
  accessToken: string,
  spaceName: string,
  text: string
): Promise<GoogleChatMessage> {
  const res = await fetch('/api/chat/messages', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ space: spaceName, text }),
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as GoogleChatMessage;
}

export function isValidGoogleChatWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'chat.googleapis.com' &&
      /^\/v1\/spaces\/[a-zA-Z0-9_-]+\/messages$/.test(parsed.pathname) &&
      Boolean(parsed.searchParams.get('key')) &&
      Boolean(parsed.searchParams.get('token'))
    );
  } catch {
    return false;
  }
}

export async function sendChatWebhookMessage(
  webhookUrl: string,
  text: string
): Promise<GoogleChatMessage> {
  const res = await fetch('/api/chat/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ webhookUrl: webhookUrl.trim(), text }),
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as GoogleChatMessage;
}
