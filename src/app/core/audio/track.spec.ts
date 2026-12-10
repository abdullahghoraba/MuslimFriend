import { clock, shuffled, suraOfTrack, trackKey } from './track';

describe('tracks', () => {
  it('names a track\'s file the same way every time, and differently for another track', () => {
    expect(trackKey('ia:item/نشيد.mp3')).toBe(trackKey('ia:item/نشيد.mp3'));
    expect(trackKey('ia:item/a.mp3')).not.toBe(trackKey('ia:item/b.mp3'));
    expect(trackKey('ia:x')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('reads the recording and sura of a sura track', () => {
    expect(suraOfTrack('sura:123:2')).toEqual({ moshaf: 123, sura: 2 });
    expect(suraOfTrack('ia:item/002.mp3')).toBeNull();
  });

  it('shuffles everything but the first', () => {
    const list = [1, 2, 3, 4, 5, 6];
    const out = shuffled(list, 3);
    expect(out[0]).toBe(4);
    expect([...out].sort()).toEqual(list);
  });

  it('writes durations as a clock', () => {
    expect(clock(185)).toBe('3:05');
    expect(clock(3729)).toBe('1:02:09');
    expect(clock(0)).toBe('0:00');
  });
});
