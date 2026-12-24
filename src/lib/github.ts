import { parseInventory, type Inventory } from './types';
import type { RepoRef } from './config';

const API = 'https://api.github.com';
/** Workshop signal can hang rather than fail; without a limit the app would say "Saving" forever. */
const TIMEOUT_MS = 20_000;

export class ConflictError extends Error {
  constructor() {
    super('The file changed on GitHub since this copy was loaded.');
    this.name = 'ConflictError';
  }
}

export class MissingFileError extends Error {
  constructor() {
    super('No inventory file in the repository yet.');
    this.name = 'MissingFileError';
  }
}

/** GitHub answered, and the answer was no. Any other failure leaves open whether a save arrived. */
export class RefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RefusedError';
  }
}

/** No answer at all: worth trying again later, unlike data that cannot be used. */
export class UnreachableError extends Error {
  constructor() {
    super('Could not reach GitHub. Check the connection.');
    this.name = 'UnreachableError';
  }
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout?.(TIMEOUT_MS) });
  } catch {
    throw new UnreachableError();
  }
}

function repoUrl(ref: RepoRef): string {
  return `${API}/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
}

function headers(token?: string): Record<string, string> {
  const h: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function decodeInventory(content: string): Inventory {
  let raw: unknown;
  try {
    raw = JSON.parse(decodeBase64Utf8(content));
  } catch {
    throw new Error('The inventory file on GitHub is not valid JSON.');
  }
  return parseInventory(raw);
}

export interface RemoteFile {
  inventory: Inventory;
  sha: string;
}

export async function fetchInventory(ref: RepoRef, token?: string): Promise<RemoteFile> {
  const url = `${repoUrl(ref)}/contents/${ref.path}?ref=${encodeURIComponent(ref.branch)}`;
  const res = await request(url, { headers: headers(token), cache: 'no-store' });

  if (res.status === 404) throw new MissingFileError();
  if (!res.ok) throw await failure(res);

  const body = (await res.json()) as { content?: string; sha: string; encoding?: string };
  // Above 1 MB this endpoint leaves the content out; the blob endpoint still has it.
  if (!body.content) return { inventory: await fetchInventoryAt(ref, body.sha, token), sha: body.sha };
  return { inventory: decodeInventory(body.content), sha: body.sha };
}

/** Reads an earlier version of the file by its blob sha: the base for a merge. */
export async function fetchInventoryAt(ref: RepoRef, sha: string, token?: string): Promise<Inventory> {
  const url = `${repoUrl(ref)}/git/blobs/${sha}`;
  const res = await request(url, { headers: headers(token) });
  if (!res.ok) throw await failure(res);
  const body = (await res.json()) as { content?: string };
  if (!body.content) throw new Error('GitHub returned no file content.');
  return decodeInventory(body.content);
}

export async function pushInventory(
  ref: RepoRef,
  token: string,
  inventory: Inventory,
  sha: string | null,
  message: string,
): Promise<string> {
  const url = `${repoUrl(ref)}/contents/${ref.path}`;
  const res = await request(url, {
    method: 'PUT',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      content: encodeUtf8Base64(JSON.stringify(inventory, null, 2) + '\n'),
      branch: ref.branch,
      ...(sha ? { sha } : {}),
    }),
  });

  if (res.status === 409 || res.status === 422) throw new ConflictError();
  if (!res.ok) throw await failure(res);

  const body = (await res.json()) as { content: { sha: string } };
  return body.content.sha;
}

/** Confirms a token works and can write, without making a commit. */
export async function checkToken(ref: RepoRef, token: string): Promise<{ login: string; canWrite: boolean }> {
  const [userRes, repoRes] = await Promise.all([
    request(`${API}/user`, { headers: headers(token) }),
    request(repoUrl(ref), { headers: headers(token) }),
  ]);
  if (!userRes.ok) throw new Error('That token was rejected by GitHub.');
  const user = (await userRes.json()) as { login: string };
  if (!repoRes.ok) throw new Error(`Token cannot see ${ref.owner}/${ref.repo}.`);
  const repo = (await repoRes.json()) as { permissions?: { push?: boolean } };
  return { login: user.login, canWrite: Boolean(repo.permissions?.push) };
}

async function failure(res: Response): Promise<Error> {
  const message = await describe(res);
  // A 5xx can come after the save went through.
  return res.status < 500 ? new RefusedError(message) : new Error(message);
}

async function describe(res: Response): Promise<string> {
  if (res.status === 401) return 'GitHub rejected the token (401).';
  if (res.status === 403) {
    return 'GitHub refused the request (403) — either the rate limit, or the token lacks Contents write.';
  }
  if (res.status === 429) return 'GitHub is limiting requests (429). Try again in a few minutes.';
  try {
    const body = (await res.json()) as { message?: string };
    return body.message ? `GitHub: ${body.message}` : `GitHub returned ${res.status}.`;
  } catch {
    return `GitHub returned ${res.status}.`;
  }
}
