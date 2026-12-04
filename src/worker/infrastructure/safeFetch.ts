import { isHttpsOnlyPublicUrl } from '../../shared/domain/validation';

export interface SafeFetchedMetadata {
  title: string | null;
  description: string | null;
  faviconUrl: string | null;
  finalUrl: string;
}

function extractMetaContent(html: string, pattern: RegExp): string | null {
  const m = pattern.exec(html);
  if (!m?.[1]) return null;
  return m[1]
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim()
    .slice(0, 300);
}

/**
 * Performs an SSRF-hardened HTTPS fetch capped at 128KB and 2 validated redirects.
 */
export async function safeFetchText(
  rawUrl: string,
  maxBytes = 131_072,
  timeoutMs = 4000,
): Promise<{ finalUrl: string; text: string }> {
  let currentUrl = rawUrl.trim();

  for (let hop = 0; hop <= 2; hop += 1) {
    if (!isHttpsOnlyPublicUrl(currentUrl)) {
      throw new Error('URL không hợp lệ hoặc thuộc vùng mạng nội bộ bị chặn');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'LifeHub-Metadata-Bot/1.0',
          Accept: 'text/html, application/json;q=0.9',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('Location');
      if (!location) throw new Error('Chuyển hướng thiếu Location');
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw new Error(`Máy chủ đích trả về mã ${response.status}`);
    }

    const reader = response.body?.getReader();
    if (!reader) return { finalUrl: currentUrl, text: '' };

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        if (remaining <= 0) break;
        chunks.push(value.length > remaining ? value.slice(0, remaining) : value);
        total += Math.min(value.length, remaining);
        if (total >= maxBytes) {
          await reader.cancel();
          break;
        }
      }
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    return {
      finalUrl: currentUrl,
      text: new TextDecoder().decode(merged),
    };
  }

  throw new Error('Quá số lần chuyển hướng cho phép');
}

export async function fetchWebsiteMetadataSafe(rawUrl: string): Promise<SafeFetchedMetadata> {
  const { finalUrl, text } = await safeFetchText(rawUrl);
  const title =
    extractMetaContent(text, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ??
    extractMetaContent(text, /<title[^>]*>([^<]+)<\/title>/i);

  const description =
    extractMetaContent(text, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ??
    extractMetaContent(text, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);

  const rawIconHref =
    extractMetaContent(text, /<link[^>]+rel=["'](?:apple-touch-icon|icon|shortcut icon)["'][^>]+href=["']([^"']+)["']/i) ??
    '/favicon.ico';

  let faviconUrl: string | null = null;
  try {
    const resolved = new URL(rawIconHref, finalUrl).toString();
    if (isHttpsOnlyPublicUrl(resolved)) {
      faviconUrl = resolved;
    }
  } catch {
    faviconUrl = null;
  }

  return {
    title: title ? title.slice(0, 80) : null,
    description: description ? description.slice(0, 300) : null,
    faviconUrl,
    finalUrl,
  };
}
