import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRewardedVideo } from '../src/platform/rewarded';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function install(platform: 'wx' | 'tt') {
  let close: (event?: { isEnded?: boolean }) => void;
  let error: () => void;
  const ad = {
    onClose: vi.fn((callback: typeof close) => { close = callback; }),
    onError: vi.fn((callback: typeof error) => { error = callback; }),
    show: vi.fn(async () => {}),
    load: vi.fn(async () => {}),
  };
  const create = vi.fn(() => ad);
  vi.stubGlobal(platform, { createRewardedVideoAd: create });
  return { ad, create, close: (ended?: boolean) => close(ended === undefined ? undefined : { isEnded: ended }), error: () => error() };
}

describe('Opt-in rewarded video', () => {
  it('hides the action on web, without a unit or SDK, and when creation fails', () => {
    const { create } = install('wx');
    vi.stubGlobal('GameGlobal', { WX_REWARDED_AD_UNIT_ID: '  ', TT_REWARDED_AD_UNIT_ID: 'id' });
    expect(createRewardedVideo('browser')).toBeNull();
    expect(createRewardedVideo('wx')).toBeNull();
    expect(createRewardedVideo('tt')).toBeNull();
    expect(create).not.toHaveBeenCalled();
    vi.stubGlobal('GameGlobal', { WX_REWARDED_AD_UNIT_ID: 'wx-id' });
    create.mockImplementationOnce(() => { throw new Error('unsupported'); });
    expect(createRewardedVideo('wx')).toBeNull();
  });

  it('uses the runtime Douyin ID and grants only on an explicit complete close', async () => {
    vi.stubGlobal('GameGlobal', { WX_REWARDED_AD_UNIT_ID: 'other', TT_REWARDED_AD_UNIT_ID: 'tt-id' });
    const { ad, create, close, error } = install('tt');
    const play = createRewardedVideo('tt')!;
    expect(create).toHaveBeenCalledWith({ adUnitId: 'tt-id' });
    expect(ad.show).not.toHaveBeenCalled();
    const first = play();
    expect(ad.show).toHaveBeenCalledTimes(1);
    await expect(play()).resolves.toBe('error');
    close(true);
    error();
    await expect(first).resolves.toBe('completed');
    for (const ended of [false, undefined]) {
      const next = play();
      close(ended);
      await expect(next).resolves.toBe('cancelled');
    }
    const failed = play();
    error();
    await expect(failed).resolves.toBe('error');
    ad.show.mockRejectedValueOnce(new Error('no fill'));
    await expect(play()).resolves.toBe('error');
    expect(ad.load).not.toHaveBeenCalled();
    expect(ad.onClose).toHaveBeenCalledTimes(1);
    expect(ad.onError).toHaveBeenCalledTimes(1);
  });

  it('uses the configured WeChat ID, retries loading once and recovers from timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('__REWARDED_AD_UNITS__', { wx: 'wx-id', tt: 'other' });
    const { ad, create, close } = install('wx');
    const play = createRewardedVideo('wx')!;
    expect(create).toHaveBeenCalledWith({ adUnitId: 'wx-id' });
    ad.show.mockRejectedValueOnce(new Error('not ready'));
    ad.load.mockRejectedValueOnce(new Error('no fill'));
    await expect(play()).resolves.toBe('error');
    expect(ad.load).toHaveBeenCalledTimes(1);
    const timeout = play();
    vi.runAllTimers();
    await expect(timeout).resolves.toBe('error');
    ad.show.mockImplementationOnce(() => { throw new Error('not ready'); });
    ad.show.mockImplementationOnce(async () => close(true));
    await expect(play()).resolves.toBe('completed');
    expect(ad.load).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
