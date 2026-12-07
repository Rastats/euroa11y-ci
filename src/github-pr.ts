import { PR_COMMENT_MARKER } from "./reporters/markdown.ts";

export interface PrCommentParams {
  token: string;
  repository: string;
  prNumber: number;
  body: string;
  apiBaseUrl?: string;
}

/**
 * Creates or updates a single sticky PR comment identified by `PR_COMMENT_MARKER`.
 * Zero dependencies: uses native Node 20+ fetch against the GitHub REST API.
 */
export async function upsertPrComment(params: PrCommentParams): Promise<{ action: "created" | "updated"; id: number }> {
  const base = (params.apiBaseUrl ?? "https://api.github.com").replace(/\/+$/, "");
  const headers = {
    Authorization: `Bearer ${params.token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "euroa11y-ci",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  const listUrl = `${base}/repos/${params.repository}/issues/${params.prNumber}/comments?per_page=100`;
  const listRes = await fetch(listUrl, { headers });
  if (!listRes.ok) {
    throw new Error(`Failed to list PR comments (HTTP ${listRes.status})`);
  }
  const comments = (await listRes.json()) as Array<{ id: number; body?: string }>;
  const existing = comments.find((c) => typeof c.body === "string" && c.body.includes(PR_COMMENT_MARKER));

  if (existing) {
    const patchUrl = `${base}/repos/${params.repository}/issues/comments/${existing.id}`;
    const patchRes = await fetch(patchUrl, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ body: params.body }),
    });
    if (!patchRes.ok) {
      throw new Error(`Failed to update PR comment #${existing.id} (HTTP ${patchRes.status})`);
    }
    return { action: "updated", id: existing.id };
  }

  const createUrl = `${base}/repos/${params.repository}/issues/${params.prNumber}/comments`;
  const createRes = await fetch(createUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ body: params.body }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create PR comment (HTTP ${createRes.status})`);
  }
  const created = (await createRes.json()) as { id: number };
  return { action: "created", id: created.id };
}
