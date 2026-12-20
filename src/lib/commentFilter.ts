// Rules for comments on feed posts that need no model (netlify/functions/moderate-comment.mts).

export const LABELS = ['ok', 'unsure', 'spam', 'abusive', 'personal_data', 'illegal', 'link'] as const;
export type CommentLabel = (typeof LABELS)[number];

export const COMMENT_MAX_LENGTH = 500;

const URL = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|io|app|ly|me|shop|xyz|info|biz|co|ru|cn|link|click|top)(\/\S*)?\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PHONE = /(\+|00)?\d[\d\s\-()./]{7,}\d/;
const HANDLE = /(^|\s)@[a-z0-9._]{3,}/i;

/**
 * A verdict when the comment is held for a person without asking the model: links, emails, phone
 * numbers and social handles (spam and private data). Null when the model should decide.
 */
export function classifyComment(body: string): { label: CommentLabel; reason: string } | null {
  if (EMAIL.test(body)) return { label: 'personal_data', reason: 'Contains an email address.' };
  if (URL.test(body)) return { label: 'link', reason: 'Contains a link.' };
  if (PHONE.test(body)) return { label: 'personal_data', reason: 'Contains a phone number.' };
  if (HANDLE.test(body)) return { label: 'link', reason: 'Mentions a social media handle.' };
  return null;
}
