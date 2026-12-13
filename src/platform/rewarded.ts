declare const __REWARDED_AD_UNITS__: { wx?: string; tt?: string };

type Result = 'completed' | 'cancelled' | 'error';
type Play = () => Promise<Result>;

/** One ad and one pair of native listeners per game session. Only a full watch grants a reward. */
export function createRewardedVideo(platform: 'browser' | 'wx' | 'tt'): Play | null {
  if (platform === 'browser') return null;
  const host = platform === 'wx' ? typeof wx !== 'undefined' && wx : typeof tt !== 'undefined' && tt;
  if (typeof host?.createRewardedVideoAd !== 'function') return null;
  const units = typeof __REWARDED_AD_UNITS__ === 'undefined' ? {} : __REWARDED_AD_UNITS__;
  const globals = typeof GameGlobal === 'undefined' ? undefined : GameGlobal;
  const id = globals?.[`${platform.toUpperCase()}_REWARDED_AD_UNIT_ID`] ?? units[platform];
  if (typeof id !== 'string' || !id.trim()) return null;

  let finish: ((result: Result) => void) | undefined;
  let ad;
  try {
    ad = host.createRewardedVideoAd({ adUnitId: id.trim() });
    if (typeof ad?.show !== 'function') return null;
    ad.onClose((event?: { isEnded?: boolean }) => finish?.(event?.isEnded === true ? 'completed' : 'cancelled'));
    ad.onError(() => finish?.('error'));
  } catch {
    return null;
  }

  return () => {
    if (finish) return Promise.resolve('error');
    return new Promise<Result>((resolve) => {
      const end = (result: Result) => {
        if (finish !== end) return;
        finish = undefined;
        clearTimeout(timer);
        resolve(result);
      };
      // A stalled network request shouldn't lock the retry dialog for the
      // whole viewing period. Allow more time once playback has started.
      let timer = setTimeout(() => end('error'), 12_000);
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
          timer = setTimeout(() => end('error'), 120_000);
        }
      };
      show().catch(() => end('error'));
    });
  };
}
