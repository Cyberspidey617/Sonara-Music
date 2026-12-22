/*
 * Pronunciation of Indian-script lyrics: Malayalam letters read the way they're sung, and English words
 * written in Malayalam or Tamil spelled as English. Made-up lines, not song lyrics.
 *
 *   npm test
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { indicScript, romanizeIndic } from '../src/renderer/src/lib/romanize';

const read = (line: string) => romanizeIndic(line, indicScript(line)!);

describe('Malayalam reading', () => {
  test('a doubled ṟ is sung "tt", and ṟ after n "t"', () => {
    assert.equal(read('കാറ്റ്'), 'kaatt');
    assert.equal(read('ചുറ്റും'), 'chuttum');
    assert.equal(read('എന്റെ'), 'ente');
    assert.equal(read('എൻ്റെ'), 'ente', 'the newer spelling with a chillu');
  });

  test('a single ṟ stays "r"', () => {
    assert.equal(read('പറയുന്നു'), 'parayunnu');
  });
});

describe('English words in Malayalam and Tamil lyrics', () => {
  test('spelled as English, with the song’s own ending', () => {
    assert.equal(read('ഹാർട്ടിൽ'), 'heartil');
    assert.equal(read('ക്ലൈമാക്സ്'), 'climax');
    assert.equal(read('എന്റെ ഹാർട്ടിൽ നീ'), 'ente heartil nee');
    assert.equal(read('ഫാലോ ചെയ്യ്'.replace('ഫാലോ', 'സ്റ്റൈൽ')), 'style cheyy');
  });

  test('Tamil too', () => {
    assert.equal(read('ஃபாலோ பண்ணு'), 'follow pannu');
    assert.equal(read('டைகர்கா'), 'tigerkaa');
  });

  test('a native word that only starts like one stays as it is', () => {
    assert.equal(read('ലവണം'), 'lavanam');
    assert.equal(read('കണ്ണിൽ'), 'kannil');
  });
});
