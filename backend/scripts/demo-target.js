export function localDemoUri(value) {
  if (!value) throw Error("Set MONGO_URI to a local demo database");
  const u = new URL(value);
  if (
    u.protocol !== "mongodb:" ||
    !["mongo", "localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
    !["/rentx", "/rentx_demo"].includes(u.pathname)
  )
    throw Error(
      "Demo users can only be seeded in a local rentx or rentx_demo database",
    );
  return value;
}
