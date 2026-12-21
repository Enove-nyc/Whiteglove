// Test stand-in for next/headers: cookies() answers from globalThis.__wgTestCookie.
exports.cookies = async () => ({
  get: (name) => {
    const v = globalThis.__wgTestCookie;
    return v ? { name, value: v } : undefined;
  },
});
exports.headers = async () => new Headers();
