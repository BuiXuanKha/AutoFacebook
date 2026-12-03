export function requireApiToken(req, res, next) {
  const expected = process.env.API_TOKEN;
  if (!expected) {
    return res.status(500).json({ error: "API_TOKEN chưa cấu hình trên server" });
  }
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : req.headers["x-api-token"];
  if (token !== expected) {
    return res.status(401).json({ error: "Token không hợp lệ" });
  }
  next();
}