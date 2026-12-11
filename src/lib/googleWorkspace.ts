import type {
  DriveFormFile,
  GmailMessageItem,
  GoogleFormDetails,
  GoogleFormResponseSummary,
  GoogleMeetSpace,
  GoogleTaskItem,
  GoogleTaskList,
} from '../types/app';

export class GoogleWorkspaceApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'GoogleWorkspaceApiError';
    this.status = status;
    this.code = code;
  }
}

async function parseWorkspaceResponse<T>(res: Response, fallbackMsg: string): Promise<T> {
  if (res.status === 204) {
    return {} as T;
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string };
  } & T;

  if (!res.ok) {
    const upstreamMsg = data?.error?.message || fallbackMsg;
    if (res.status === 401) {
      throw new GoogleWorkspaceApiError(
        'ماوەی چوونەژوورەوەی Google Workspace بەسەرچووە. تکایە دووبارە پەیوەندی ببەستەرەوە.',
        401,
        'UNAUTHORIZED'
      );
    }
    if (res.status === 403) {
      throw new GoogleWorkspaceApiError(
        `ڕێگەپێدان نییە یان API چالاک نەکراوە: ${upstreamMsg}`,
        403,
        data?.error?.status || 'FORBIDDEN'
      );
    }
    throw new GoogleWorkspaceApiError(upstreamMsg, res.status, data?.error?.status);
  }
  return data;
}

function decodeBase64UrlUtf8(input?: string): string {
  if (!input) return '';
  try {
    const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4;
    const padded = pad ? base64 + '='.repeat(4 - pad) : base64;
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047(text: string): string {
  // Encode non-ASCII subjects safely for Gmail MIME headers
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(bin)}?=`;
}

// -----------------------------------------------------------------------------
// 1. Gmail API
// -----------------------------------------------------------------------------
interface RawGmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: RawGmailPart[];
}

function extractPlainTextFromPayload(part?: RawGmailPart): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return decodeBase64UrlUtf8(part.body.data);
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      const txt = extractPlainTextFromPayload(child);
      if (txt) return txt;
    }
  }
  if (part.body?.data) {
    return decodeBase64UrlUtf8(part.body.data).replace(/<[^>]+>/g, ' ').trim();
  }
  return '';
}

export async function listGmailMessages(
  accessToken: string,
  query = ''
): Promise<GmailMessageItem[]> {
  const qParam = query.trim() ? `&q=${encodeURIComponent(query.trim())}` : '';
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=12${qParam}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const listData = await parseWorkspaceResponse<{
    messages?: Array<{ id: string; threadId: string }>;
  }>(listRes, 'نەتوانرا نامەکانی Gmail بهێنرێن.');

  const refs = listData.messages ?? [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.slice(0, 10).map(async (ref) => {
      const safeId = encodeURIComponent(ref.id);
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${safeId}?format=full`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!res.ok) return null;
      const full = (await res.json()) as {
        id: string;
        threadId: string;
        snippet?: string;
        labelIds?: string[];
        payload?: {
          headers?: Array<{ name?: string; value?: string }>;
        } & RawGmailPart;
      };
      const headers = full.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

      const labels = full.labelIds ?? [];
      const bodyText = extractPlainTextFromPayload(full.payload) || full.snippet || '';

      return {
        id: full.id,
        threadId: full.threadId,
        subject: getHeader('Subject') || '(بێ ناونیشان)',
        from: getHeader('From') || 'نەناسراو',
        to: getHeader('To') || '',
        date: getHeader('Date') || '',
        snippet: full.snippet || '',
        bodyText,
        isUnread: labels.includes('UNREAD'),
        labelIds: labels,
      } satisfies GmailMessageItem;
    })
  );

  return details.filter((item): item is GmailMessageItem => Boolean(item));
}

export async function sendGmailMessage(
  accessToken: string,
  to: string,
  subject: string,
  body: string
): Promise<void> {
  const cleanTo = to.replace(/[\r\n]+/g, '').trim();
  const cleanSubject = subject.replace(/[\r\n]+/g, ' ').trim();
  const mime = [
    `To: ${cleanTo}`,
    `Subject: ${encodeRfc2047(cleanSubject || 'Message from Saad')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
  ].join('\r\n');

  const raw = encodeBase64UrlUtf8(mime);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });
  await parseWorkspaceResponse(res, 'ناردنی ئیمەیڵ سەرکەوتوو نەبوو.');
}

export async function trashGmailMessage(
  accessToken: string,
  messageId: string
): Promise<void> {
  const safeId = encodeURIComponent(messageId);
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${safeId}/trash`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await parseWorkspaceResponse(res, 'گواستنەوەی ئیمەیڵ بۆ سەتڵی خاشاک سەرکەوتوو نەبوو.');
}

// -----------------------------------------------------------------------------
// 2. Google Meet API
// -----------------------------------------------------------------------------
export async function createGoogleMeetSpace(
  accessToken: string
): Promise<GoogleMeetSpace> {
  const res = await fetch('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  return parseWorkspaceResponse<GoogleMeetSpace>(
    res,
    'دروستکردنی ژووری کۆبوونەوەی Google Meet سەرکەوتوو نەبوو.'
  );
}

// -----------------------------------------------------------------------------
// 3. Google Tasks API
// -----------------------------------------------------------------------------
export async function listGoogleTaskLists(
  accessToken: string
): Promise<GoogleTaskList[]> {
  const res = await fetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await parseWorkspaceResponse<{ items?: GoogleTaskList[] }>(
    res,
    'نەتوانرا لیستی ئەرکەکان بهێنرێت.'
  );
  return data.items ?? [];
}

export async function listGoogleTasks(
  accessToken: string,
  taskListId: string
): Promise<GoogleTaskItem[]> {
  const safeList = encodeURIComponent(taskListId);
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeList}/tasks?showCompleted=true&showHidden=true&maxResults=40`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = await parseWorkspaceResponse<{ items?: GoogleTaskItem[] }>(
    res,
    'نەتوانرا ئەرکەکان بهێنرێن.'
  );
  return data.items ?? [];
}

export async function createGoogleTask(
  accessToken: string,
  taskListId: string,
  title: string,
  notes?: string
): Promise<GoogleTaskItem> {
  const safeList = encodeURIComponent(taskListId);
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeList}/tasks`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: title.trim(),
        ...(notes?.trim() ? { notes: notes.trim() } : {}),
      }),
    }
  );
  return parseWorkspaceResponse<GoogleTaskItem>(res, 'زیادکردنی ئەرک سەرکەوتوو نەبوو.');
}

export async function toggleGoogleTaskStatus(
  accessToken: string,
  taskListId: string,
  taskId: string,
  nextStatus: 'needsAction' | 'completed'
): Promise<GoogleTaskItem> {
  const safeList = encodeURIComponent(taskListId);
  const safeTask = encodeURIComponent(taskId);
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeList}/tasks/${safeTask}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: nextStatus }),
    }
  );
  return parseWorkspaceResponse<GoogleTaskItem>(
    res,
    'نوێکردنەوەی دۆخی ئەرک سەرکەوتوو نەبوو.'
  );
}

export async function deleteGoogleTask(
  accessToken: string,
  taskListId: string,
  taskId: string
): Promise<void> {
  const safeList = encodeURIComponent(taskListId);
  const safeTask = encodeURIComponent(taskId);
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeList}/tasks/${safeTask}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await parseWorkspaceResponse(res, 'سڕینەوەی ئەرک سەرکەوتوو نەبوو.');
}

// -----------------------------------------------------------------------------
// 4. Google Forms API + Drive Form Discovery
// -----------------------------------------------------------------------------
export function extractGoogleFormId(rawInput: string): string {
  const trimmed = rawInput.trim();
  const urlMatch = trimmed.match(/\/forms\/d\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed;
}

export async function listDriveForms(accessToken: string): Promise<DriveFormFile[]> {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.form' and trashed=false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&pageSize=15&orderBy=modifiedTime desc`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = await parseWorkspaceResponse<{ files?: DriveFormFile[] }>(
    res,
    'نەتوانرا لیستی فۆڕمەکان لە Google Drive بهێنرێت.'
  );
  return data.files ?? [];
}

export async function fetchGoogleFormAndResponses(
  accessToken: string,
  rawFormId: string
): Promise<{
  form: GoogleFormDetails;
  responses: GoogleFormResponseSummary[];
}> {
  const safeId = encodeURIComponent(extractGoogleFormId(rawFormId));
  const [formRes, respRes] = await Promise.all([
    fetch(`https://forms.googleapis.com/v1/forms/${safeId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    fetch(`https://forms.googleapis.com/v1/forms/${safeId}/responses?pageSize=20`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  ]);

  const rawForm = await parseWorkspaceResponse<{
    formId: string;
    info?: { title?: string; description?: string };
    responderUri?: string;
    items?: Array<{
      itemId?: string;
      title?: string;
      description?: string;
      questionItem?: { question?: { questionId?: string } };
    }>;
  }>(formRes, 'نەتوانرا فۆڕمەکە بخوێنرێتەوە.');

  const questionTitleById: Record<string, string> = {};
  const mappedItems = (rawForm.items ?? []).map((it) => {
    const qId = it.questionItem?.question?.questionId;
    if (qId && it.title) {
      questionTitleById[qId] = it.title;
    }
    return {
      itemId: it.itemId,
      title: it.title || '(پرسیار)',
      description: it.description,
      kind: it.questionItem ? 'question' : 'section',
    };
  });

  let responses: GoogleFormResponseSummary[] = [];
  if (respRes.ok) {
    const rawResp = (await respRes.json()) as {
      responses?: Array<{
        responseId: string;
        lastSubmittedTime?: string;
        respondentEmail?: string;
        answers?: Record<
          string,
          { textAnswers?: { answers?: Array<{ value?: string }> } }
        >;
      }>;
    };
    responses = (rawResp.responses ?? []).map((r) => {
      const answersPreview = Object.entries(r.answers ?? {}).map(([qId, ans]) => ({
        questionTitle: questionTitleById[qId] || qId,
        value:
          ans.textAnswers?.answers
            ?.map((a) => a.value || '')
            .filter(Boolean)
            .join(', ') || '—',
      }));
      return {
        responseId: r.responseId,
        lastSubmittedTime: r.lastSubmittedTime,
        respondentEmail: r.respondentEmail,
        answersPreview,
      };
    });
  }

  return {
    form: {
      formId: rawForm.formId,
      title: rawForm.info?.title || 'Google Form',
      description: rawForm.info?.description,
      responderUri: rawForm.responderUri,
      items: mappedItems,
    },
    responses,
  };
}
