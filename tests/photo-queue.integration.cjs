// Invoked by a disposable Django LiveServerTestCase; never accepts a production URL.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { setup, photos } = require('./photoQueueHarness.cjs');
const fixture = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
assert.match(fixture.url, /^http:\/\/localhost:\d+\/api$/);
// Tiny valid JPEG fixture; native decoding/encoding is a separate device acceptance gate.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAB//2Q==','base64');
(async () => {
  for (const item of fixture.cases) {
    const env = setup({ native: false });
    let lost = 0, posts = 0;
    const request = async (url, options) => {
      const response = await fetch(fixture.url + url, { ...options, headers: { Authorization: `JWT ${item.token}` } });
      const result = await response.json();
      if (!response.ok) throw new Error(`HTTP error: ${response.status}`);
      return result;
    };
    env.http.get = (url, options) => request(url, options);
    env.http.post = async (url, form, options) => {
      posts++;
      const body = new FormData();
      form.values.forEach(([key, value]) => {
        if (key === 'photo') body.append(key, new Blob([jpeg], { type: value.type }), value.name);
        else body.append(key, value);
      });
      const response = await request(url, { ...options, method: 'POST', body });
      // Both a dropped connection and Heroku's 499 can hide committed photos.
      if (lost++ === 0) throw new Error('Network request failed after server commit');
      if (lost === 2) throw new Error('HTTP error: 499 Client Connection Idle after server commit');
      return response;
    };
    await env.queue.setOwner(item.owner);
    await env.queue.enqueue(String(item.jobId), 'Fictional photo job', photos(16));
    while (env.queue.running) await new Promise(resolve => setTimeout(resolve, 10));
    env.advance(); await env.queue.pump();
    env.advance(); await env.queue.pump();
    const selection = env.queue.selections[0];
    assert.equal(selection.state, item.role === 'unrelated' ? 'failed' : 'done');
    if (item.role !== 'unrelated') { assert.equal(selection.photos.length, 16); assert.equal(posts, 6); }
    else { assert.equal(posts, 0); assert.equal(selection.entries.filter(e => e.done).length, 0); }
    console.log(`${item.role}: ${selection.state}; ${selection.photos.length} confirmed photos; ${posts} requests`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
