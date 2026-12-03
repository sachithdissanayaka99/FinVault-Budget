function normalizeAccessToken(value) {
  const token = String(value || "").replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "");
  if (!token) throw new Error("Enter your sign-in password.");
  if (!/^[A-Za-z0-9._~+/-]+=*$/.test(token)) {
    throw new Error("The pasted password contains unsupported characters. Copy the complete current value again, without quotes or extra text.");
  }
  return token;
}

export { normalizeAccessToken };
