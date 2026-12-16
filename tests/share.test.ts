import { test } from "node:test";
import assert from "node:assert/strict";
import { copyLink, shareLink, sharePicture, type Device } from "../src/lib/share.ts";

const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
const named = (name: string) => Object.assign(new Error(name), { name });
const device = (over: Partial<Device> = {}) => {
  const did: string[] = [];
  const d: Device = {
    canShare: () => true,
    share: async (x) => void did.push(`share ${JSON.stringify(Object.keys(x ?? {}))}`),
    copy: async (t) => void did.push(`copy ${t}`),
    save: (f) => void did.push(`save ${f.name}`),
    ...over,
  };
  return { d, did };
};

test("the picture goes alone, so Instagram Stories stays in the menu", async () => {
  const { d, did } = device();
  assert.equal(await sharePicture(d, file), "");
  assert.deepEqual(did, ['share ["files"]']);
});

test("without a share menu for pictures it is saved", async () => {
  for (const over of [{ canShare: () => false }, { canShare: undefined, share: undefined }]) {
    const { d, did } = device(over);
    assert.match(await sharePicture(d, file), /saving/i);
    assert.deepEqual(did, ["save a.jpg"]);
  }
});

test("closing the share menu is not an error", async () => {
  const { d, did } = device({ share: async () => { throw named("AbortError"); } });
  assert.equal(await sharePicture(d, file), "");
  assert.deepEqual(did, []);
});

test("a tap that went stale while the picture loaded asks for another", async () => {
  const { d, did } = device({ share: async () => { throw named("NotAllowedError"); } });
  assert.match(await sharePicture(d, file), /again/i);
  assert.deepEqual(did, []);
});

test("any other share failure saves the picture", async () => {
  const { d, did } = device({ share: async () => { throw named("DataError"); } });
  assert.match(await sharePicture(d, file), /saving/i);
  assert.deepEqual(did, ["save a.jpg"]);
});

test("a refused clipboard shows the link instead", async () => {
  assert.match(await copyLink(device().d, "https://x.test/a"), /copied/i);
  assert.match(await copyLink(device({ copy: async () => { throw named("NotAllowedError"); } }).d, "https://x.test/a"), /https:\/\/x\.test\/a/);
});

test("a second tap while the share menu is open does nothing", async () => {
  const { d, did } = device({ share: async () => { throw named("InvalidStateError"); } });
  assert.equal(await sharePicture(d, file), "");
  assert.equal(await shareLink(d, "https://x.test/a", "A"), "");
  assert.deepEqual(did, []);
});
