import { test } from "node:test";
import assert from "node:assert/strict";

import { recordAnchorId } from "./record-anchor";

const RECORD_ID = "d7d57ea2-50ea-4ed7-b234-66eb47957b38";
const OTHER_ID = "acb173f3-3594-469c-bede-d6c0dfe5ab45";

test("the reminder query selects the exact record after a sign-in that loses the hash", () => {
  assert.equal(recordAnchorId(`?view=life&tab=receipts&record=${RECORD_ID}`, ""), RECORD_ID);
  assert.equal(recordAnchorId(`?record=${RECORD_ID.toUpperCase()}`, ""), RECORD_ID);
  assert.equal(recordAnchorId(`?record=${RECORD_ID}`, `#record-${OTHER_ID}`), RECORD_ID);
});

test("existing record hashes still select the record, including when a query is invalid", () => {
  assert.equal(recordAnchorId("", `#record-${RECORD_ID}`), RECORD_ID);
  assert.equal(recordAnchorId("?tab=bills", `#record-${RECORD_ID.toUpperCase()}`), RECORD_ID);
  assert.equal(recordAnchorId("", `#RECORD-${RECORD_ID.toUpperCase()}`), RECORD_ID);
  assert.equal(recordAnchorId("?record=invalid", `#record-${RECORD_ID}`), RECORD_ID);
});

test("malformed or ambiguous ids cannot become a record selector or navigation path", () => {
  for (const id of ["", "undefined", `${RECORD_ID}/edit`, `${RECORD_ID}#other`, `${RECORD_ID}\n`, `${RECORD_ID}\r`, 'x\"] [data-secret="', "--------------------0000000000000000", "d7d57ea2-50ea-0ed7-b234-66eb47957b38"]) {
    assert.equal(recordAnchorId(`?record=${encodeURIComponent(id)}`, ""), null, id);
    assert.equal(recordAnchorId("", `#record-${id}`), null, id);
  }
  assert.equal(recordAnchorId(`?record=${RECORD_ID}&record=${OTHER_ID}`, ""), null);
  assert.equal(recordAnchorId(`?record=${RECORD_ID}&record=${OTHER_ID}`, `#record-${RECORD_ID}`), RECORD_ID);
  assert.equal(recordAnchorId("?tab=records", "#new-record"), null);
});
