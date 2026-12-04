declare const __APP_BUILD_ID__: string | undefined;
declare const __APP_GIT_SHA__: string | undefined;
declare const __APP_BUILT_AT__: string | undefined;

export interface AppBuildInfo {
  version: string;
  gitSha: string;
  builtAt: string;
}

export const APP_BUILD_INFO: AppBuildInfo = {
  version: typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : 'dev',
  gitSha: typeof __APP_GIT_SHA__ === 'string' && __APP_GIT_SHA__ ? __APP_GIT_SHA__ : 'dev',
  builtAt:
    typeof __APP_BUILT_AT__ === 'string' && __APP_BUILT_AT__
      ? __APP_BUILT_AT__
      : new Date().toISOString(),
};

export async function fetchLatestBuildInfo(): Promise<AppBuildInfo | null> {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<AppBuildInfo>;
    if (typeof data.version !== 'string' || !data.version.trim()) return null;
    return {
      version: data.version.trim(),
      gitSha: typeof data.gitSha === 'string' ? data.gitSha.trim() : '',
      builtAt: typeof data.builtAt === 'string' ? data.builtAt.trim() : '',
    };
  } catch {
    return null;
  }
}
