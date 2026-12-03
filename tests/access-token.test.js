import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAccessToken } from "../js/core/access-token.js";

test("pasted credentials remove whitespace and invisible clipboard characters without changing case", () => {
  assert.equal(normalizeAccessToken(" \tgithub_pat_AbC\u200B123\u200C_\u200DDeF\u2060\uFEFF\r\n"), "github_pat_AbC123_DeF");
  assert.equal(normalizeAccessToken("ghp_AbC 123\nDef"), "ghp_AbC123Def");
});

test("intact credentials are unchanged and malformed pasted text is rejected locally", () => {
  assert.equal(normalizeAccessToken("github_pat_MixedCASE123"), "github_pat_MixedCASE123");
  assert.throws(() => normalizeAccessToken(" \u200B "), /Enter your sign-in password/);
  assert.throws(() => normalizeAccessToken('"github_pat_example"'), /unsupported characters/);
  assert.throws(() => normalizeAccessToken("github_pat_\u0430123"), /unsupported characters/);
});
