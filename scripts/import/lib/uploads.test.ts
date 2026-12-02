import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildUploadMap,
  mediaPath,
  rewriteJson,
  rewriteText,
  storageUrl,
  uploadFileName,
} from './uploads.ts';

const BASE = 'http://127.0.0.1:54321';
const ID = '01a1c669-d86f-7c85-a68e-0ffc5774e600';
const PUBLIC = `${BASE}/storage/v1/object/public/media`;

const media = [
  {
    id: ID,
    url: '/uploads/borscht_3f9a.JPG',
    formats: {
      small: { url: '/uploads/small_borscht_3f9a.JPG' },
      thumbnail: { url: '/uploads/thumbnail_borscht_3f9a.JPG' },
    },
  },
  { id: '01a1c669-d86f-7c85-a68e-0ffc5774e601', url: '/uploads/зона 1.png', formats: null },
];
const map = buildUploadMap(media);

describe('mediaPath', () => {
  it('is <id>.<ext>, the extension lowercased', () => {
    assert.equal(mediaPath(media[0]!), `${ID}.jpg`);
  });

  it('refuses a url that is not /uploads/<file>.<ext>', () => {
    assert.throws(() => mediaPath({ id: ID, url: '/elsewhere/a.jpg' }), /not \/uploads\//);
    assert.throws(() => mediaPath({ id: ID, url: '/uploads/no-extension' }), /not \/uploads\//);
  });

  it('never puts the file name in the error', () => {
    assert.throws(
      () => mediaPath({ id: ID, url: '/uploads/secret-name' }),
      (error: Error) => !error.message.includes('secret-name'),
    );
  });
});

describe('uploadFileName', () => {
  it('reads /uploads/<file> only', () => {
    assert.equal(uploadFileName('/uploads/a.jpg'), 'a.jpg');
    assert.equal(uploadFileName('/uploads/sub/a.jpg'), null);
    assert.equal(uploadFileName('https://x/uploads/a.jpg'), null);
  });
});

describe('storageUrl', () => {
  it('builds the public URL, without a double slash', () => {
    assert.equal(storageUrl(`${BASE}/`, 'a b.png'), `${PUBLIC}/a%20b.png`);
  });
});

describe('rewriteText', () => {
  it('rewrites a relative link', () => {
    const result = rewriteText('<img src="/uploads/borscht_3f9a.JPG">', map, BASE);
    assert.equal(result.value, `<img src="${PUBLIC}/${ID}.jpg">`);
    assert.deepEqual(result.unknown, []);
  });

  it("rewrites an absolute link on any origin (Strapi's localhost:1338)", () => {
    const text =
      'a http://localhost:1338/uploads/borscht_3f9a.JPG b https://api-simplefood.kozyr.info/uploads/borscht_3f9a.JPG';
    assert.equal(rewriteText(text, map, BASE).value, `a ${PUBLIC}/${ID}.jpg b ${PUBLIC}/${ID}.jpg`);
  });

  it('points a resized copy at its original', () => {
    assert.equal(
      rewriteText('![x](/uploads/small_borscht_3f9a.JPG)', map, BASE).value,
      `![x](${PUBLIC}/${ID}.jpg)`,
    );
  });

  it('matches encoded and Cyrillic file names', () => {
    const encoded = rewriteText(
      `<img src="/uploads/${encodeURIComponent('зона 1.png')}">`,
      map,
      BASE,
    );
    assert.equal(encoded.value, `<img src="${PUBLIC}/01a1c669-d86f-7c85-a68e-0ffc5774e601.png">`);
  });

  it('stops at a query string or a fragment', () => {
    assert.equal(
      rewriteText('/uploads/borscht_3f9a.JPG?v=2', map, BASE).value,
      `${PUBLIC}/${ID}.jpg?v=2`,
    );
  });

  it('leaves an unknown file as it is and reports it', () => {
    const result = rewriteText('<img src="/uploads/missing.png">', map, BASE);
    assert.equal(result.value, '<img src="/uploads/missing.png">');
    assert.deepEqual(result.unknown, ['missing.png']);
  });

  it('leaves text without links alone', () => {
    assert.equal(rewriteText('Борщ & uploads', map, BASE).value, 'Борщ & uploads');
  });
});

describe('rewriteJson', () => {
  it('rewrites strings at any depth and keeps everything else', () => {
    const data = {
      html: '<img src="/uploads/borscht_3f9a.JPG">',
      items: [{ text: 'http://localhost:1338/uploads/missing.png', n: 2 }],
      imageId: ID,
      on: true,
      none: null,
    };
    const result = rewriteJson(data, map, BASE);
    assert.deepEqual(result.value, {
      html: `<img src="${PUBLIC}/${ID}.jpg">`,
      items: [{ text: 'http://localhost:1338/uploads/missing.png', n: 2 }],
      imageId: ID,
      on: true,
      none: null,
    });
    assert.deepEqual(result.unknown, ['missing.png']);
  });
});
