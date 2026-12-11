import axios from 'axios';
import { SearchResult } from '../../types.js';
import { buildAxiosRequestOptions } from '../../utils/httpRequest.js';
import { isPrivateOrLocalHostname } from '../../utils/urlSafety.js';

// Keyless search uses the API's default ten-result window, without paid options.
const CONTEXT_MAX_RESULTS = 10;

export async function searchContext(query: string, limit: number): Promise<SearchResult[]> {
    if (!Number.isFinite(limit) || limit <= 0) {
        return [];
    }
    const maxResults = Math.min(Math.floor(limit), CONTEXT_MAX_RESULTS);
    if (maxResults === 0) {
        return [];
    }
    const cleanQuery = query.trim();
    if (!cleanQuery || Array.from(cleanQuery).length > 500) {
        throw new Error('Context Search query must contain 1–500 characters');
    }

    let data: unknown;
    try {
        const response = await axios.post('https://api.context.dev/v1/web/search', { query: cleanQuery }, buildAxiosRequestOptions({
            trustedStaticHost: true,
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            timeout: 15000,
            maxContentLength: 2 * 1024 * 1024
        }));
        data = response.data;
    } catch (error) {
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        throw new Error(status ? `Context Search request failed (HTTP ${status})` : 'Context Search request failed');
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Context Search returned an invalid response');
    }
    const payload = data as Record<string, unknown>;
    if (!Array.isArray(payload.results) || 'error' in payload || 'error_code' in payload
        || ('partial' in payload && payload.partial !== false)) {
        throw new Error('Context Search returned an incomplete or invalid response');
    }

    const results: SearchResult[] = [];
    for (const hit of payload.results) {
        if (!hit || typeof hit !== 'object' || typeof hit.url !== 'string') {
            continue;
        }
        let url: URL;
        try {
            url = new URL(hit.url);
        } catch {
            continue;
        }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || isPrivateOrLocalHostname(url.hostname)) {
            continue;
        }
        results.push({
            title: typeof hit.title === 'string' && hit.title.trim() ? hit.title.trim() : url.hostname,
            url: url.toString(),
            description: typeof hit.description === 'string' ? hit.description.trim().replace(/\s+/g, ' ').slice(0, 500) : '',
            source: url.hostname,
            engine: 'context'
        });
        if (results.length >= maxResults) {
            break;
        }
    }
    return results;
}
