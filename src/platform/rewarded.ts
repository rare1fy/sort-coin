declare const __REWARDED_AD_UNITS__: { wx?: string; tt?: string };

type Result = 'completed' | 'cancelled' | 'error';
type Play = () => Promise<Result>;

type AdPlatform = 'browser' | 'wx' | 'tt';
declare global {
  interface Window {
    __BRIM_REWARDED_AD__?: (signal: AbortSignal) => Promise<'completed' | 'cancelled' | 'unavailable' | 'failed'>;
  }
}

function unitId(platform: 'wx' | 'tt') {
  const units = typeof __REWARDED_AD_UNITS__ === 'undefined' ? {} : __REWARDED_AD_UNITS__;
  const globals = typeof GameGlobal === 'undefined' ? undefined : GameGlobal;
  const id = globals?.[`${platform.toUpperCase()}_REWARDED_AD_UNIT_ID`] ?? units[platform];
  return typeof id === 'string' ? id.trim() : '';
}

// A configured provider that fails to initialize is not a house promotion.
export function hasRewardedProvider(platform: AdPlatform) {
  return platform === 'browser'
    ? typeof window !== 'undefined' && typeof window.__BRIM_REWARDED_AD__ === 'function'
    : !!unitId(platform);
}

async function showWeb(): Promise<Result> {
  const controller = new AbortController();
  let timer!: ReturnType<typeof setTimeout>;
  try {
    const timeout = new Promise<'error'>(resolve => { timer = setTimeout(() => resolve('error'), 180_000); });
    const result = await Promise.race([window.__BRIM_REWARDED_AD__?.(controller.signal), timeout]);
    return result === 'completed' || result === 'cancelled' ? result : 'error';
  } catch {
    return 'error';
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** Only an explicit full watch grants a reward. */
export function createRewardedVideo(platform: AdPlatform): Play | null {
  if (platform === 'browser') return hasRewardedProvider(platform) ? showWeb : null;
  const host = platform === 'wx' ? typeof wx !== 'undefined' && wx : typeof tt !== 'undefined' && tt;
  if (typeof host?.createRewardedVideoAd !== 'function') return null;
  const id = unitId(platform);
  if (!id) return null;

  let finish: ((result: Result) => void) | undefined;
  let ad: any;
  const init = () => {
    const current = host.createRewardedVideoAd({ adUnitId: id });
    ad = current;
    if (typeof ad?.show !== 'function') return null;
    ad.onClose((event?: { isEnded?: boolean }) => {
      if (current === ad) finish?.(event?.isEnded === true ? 'completed' : 'cancelled');
    });
    ad.onError(() => { if (current === ad) finish?.('error'); });
    return ad;
  };
  try {
    if (!init()) return null;
  } catch {
    return null;
  }

  return () => {
    if (finish) return Promise.resolve('error');
    if (!ad) {
      try { if (!init()) return Promise.resolve('error'); }
      catch { return Promise.resolve('error'); }
    }
    return new Promise<Result>((resolve) => {
      const end = (result: Result) => {
        if (finish !== end) return;
        finish = undefined;
        clearTimeout(timer);
        resolve(result);
      };
      // A stalled network request shouldn't lock the retry dialog for the
      // whole viewing period. Allow more time once playback has started.
      const timeout = () => {
        if (finish !== end) return;
        const expired = ad;
        ad = undefined;
        try { expired.destroy?.(); } catch { /* already disposed */ }
        end('error');
      };
      let timer = setTimeout(timeout, 12_000);
      finish = end;

      // Call show in the tap handler. WeChat may need one explicit load after a failed show.
      const show = async () => {
        try {
          await ad.show();
        } catch {
          if (finish !== end) return;
          if (platform !== 'wx' || !ad.load) return end('error');
          await ad.load();
          if (finish === end) await ad.show();
        }
        if (finish === end) {
          clearTimeout(timer);
          timer = setTimeout(timeout, 120_000);
        }
      };
      show().catch(() => end('error'));
    });
  };
}
